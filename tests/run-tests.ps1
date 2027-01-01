#Requires -Version 7.0

# Determine the path to this script (we'll use this to figure out relative positions of other files)
$SOURCE = $MyInvocation.MyCommand.Path

# Check if verbose mode is enabled (GitHub Actions debug mode or explicit flag)
$VERBOSE_MODE = $env:RUNNER_DEBUG -eq "1" -or $env:QUARTO_TEST_VERBOSE -eq "true"

# ------ Setting all the paths required

if ($VERBOSE_MODE) {
  Write-Host "> Setting all the paths required..."
}

# Tests folder 
# e.g quarto-cli/tests folder
$SCRIPT_PATH = Split-Path -Path $SOURCE

# Project folder
# e.g quarto-cli project folder 
$QUARTO_ROOT = Split-Path $SCRIPT_PATH

# Source folder
# e.g quarto-cli/src folder
$QUARTO_SRC_DIR= Join-Path $QUARTO_ROOT "src"

# .sh version has source $SCRIPT_PATH/../package/scripts/common/utils.sh for configure.sh requirements
# but configure.cmd does not need it

# Quarto binary folder
# e.g quarto-cli/package/dist/bin
$QUARTO_BIN_PATH = Join-Path $QUARTO_ROOT "package" "dist" "bin"
# Deno binary in tools/
$QUARTO_DENO = Join-Path $QUARTO_BIN_PATH "tools" "x86_64" "deno.exe"

# Shared resource folder
# e.g quarto-cli/src/resources
$QUARTO_SHARE_PATH = Join-Path $QUARTO_ROOT "src" "resources"


# ----- Restoring tests environnment ---------

If ( $null -eq $Env:GITHUB_ACTION -and $null -eq $Env:QUARTO_TESTS_NO_CONFIG ) {
  Write-Host "> Checking and configuring environment for tests"
  . ./configure-test-env.ps1
}

# ----- Preparing running tests ------------

if ($VERBOSE_MODE) {
  Write-Host "> Preparing running tests..."
}

# Exporting some variables with paths as env var required for running quarto
$Env:QUARTO_ROOT = $QUARTO_ROOT
$Env:QUARTO_BIN_PATH = $QUARTO_BIN_PATH
$Env:QUARTO_SHARE_PATH = $QUARTO_SHARE_PATH

# Activated debug mode by default for stack trace
$Env:QUARTO_DEBUG = "true"

# fixtures run .ts project scripts; the Deno-to-Node notice would trip
# noErrorsOrWarnings verifiers. smoke/run/run-deno-notice.test.ts re-enables it.
$Env:QUARTO_RUN_DENO_NOTICE = "0"

# Set DENO_DIR to cache location (respects QUARTO_DENO_DIR override)
If ($null -eq $Env:QUARTO_DENO_DIR) {
  $Env:DENO_DIR = Join-Path $QUARTO_BIN_PATH "deno_cache"
} Else {
  $Env:DENO_DIR = $Env:QUARTO_DENO_DIR
}

# QUARTO_TEST_BIN selects an installed Quarto outside this checkout.
# The harness still uses the dev runtime configured above.
If (-not [string]::IsNullOrEmpty($Env:QUARTO_TEST_BIN)) {
  If (-not (Test-Path $Env:QUARTO_TEST_BIN)) {
    Write-Host -ForegroundColor red "ERROR: QUARTO_TEST_BIN ($($Env:QUARTO_TEST_BIN)) does not exist"
    Exit 1
  }
  # Strip dev paths while probing the installed binary. Shared list, see
  # tests/binary-mode-strip-env.txt (also read by quarto-cmd.ts and run-tests.sh).
  $stripEnvFile = Join-Path $SCRIPT_PATH "binary-mode-strip-env.txt"
  If (-not (Test-Path $stripEnvFile)) {
    Write-Host -ForegroundColor red "ERROR: strip-env list file not found: $stripEnvFile"
    Exit 1
  }
  $probeStrip = @(Get-Content $stripEnvFile | ForEach-Object { $_.Trim() } | Where-Object { $_ -ne "" -and -not $_.StartsWith("#") })
  If ($probeStrip.Count -eq 0) {
    Write-Host -ForegroundColor red "ERROR: strip-env list file yielded no variable names: $stripEnvFile"
    Exit 1
  }
  ForEach ($name in $probeStrip) {
    If ($name -notmatch "^[A-Za-z_][A-Za-z0-9_]*$") {
      Write-Host -ForegroundColor red "ERROR: strip-env list file contains an invalid variable name: $name"
      Exit 1
    }
  }
  $probeSaved = @{}
  ForEach ($name in $probeStrip) {
    $probeSaved[$name] = [Environment]::GetEnvironmentVariable($name)
    Remove-Item "Env:$name" -ErrorAction SilentlyContinue
  }
  Try {
    $QUARTO_TEST_BIN_VERSION = & $Env:QUARTO_TEST_BIN --version
    $QUARTO_TEST_BIN_PROBE_EXIT = $LASTEXITCODE
  } Finally {
    ForEach ($name in $probeStrip) {
      If ($null -ne $probeSaved[$name]) {
        [Environment]::SetEnvironmentVariable($name, $probeSaved[$name])
      }
    }
  }
  If ($QUARTO_TEST_BIN_PROBE_EXIT -ne 0) {
    Write-Host -ForegroundColor red "ERROR: QUARTO_TEST_BIN ($($Env:QUARTO_TEST_BIN)) exited with code $QUARTO_TEST_BIN_PROBE_EXIT while reporting its version."
    Exit 1
  }
  If ([string]::IsNullOrWhiteSpace($QUARTO_TEST_BIN_VERSION)) {
    Write-Host -ForegroundColor red "ERROR: QUARTO_TEST_BIN ($($Env:QUARTO_TEST_BIN)) did not report a version."
    Write-Host -ForegroundColor red "The distribution is likely incomplete (missing share/version)."
    Exit 1
  }
  If ($QUARTO_TEST_BIN_VERSION -eq "99.9.9") {
    Write-Host -ForegroundColor red "ERROR: QUARTO_TEST_BIN reports the dev version sentinel 99.9.9."
    Write-Host -ForegroundColor red "The selected launcher runs the dev sources because it has a sibling src/quarto.ts."
    Write-Host -ForegroundColor red "Point QUARTO_TEST_BIN at a built distribution extracted outside the git checkout."
    Exit 1
  }
  Write-Host "> BINARY MODE: testing built quarto $QUARTO_TEST_BIN_VERSION at $($Env:QUARTO_TEST_BIN)"
}

# Preparing running Deno with default arguments

$QUARTO_IMPORT_MAP_ARG="--importmap=$(Join-Path $QUARTO_SRC_DIR "import_map.json")"
$QUARTO_DENO_OPTIONS="--config test-conf.json --v8-flags=--enable-experimental-regexp-engine,--max-old-space-size=8192,--max-heap-size=8192 --unstable-kv --unstable-ffi --no-lock --allow-all --check"

# Parsing argument passed to the script

# We Don't use `param()` or `$args` - instead, we do our own argument parsing because
# PowerShell quietly strips -- from the list of arguments and `--` is need for Deno to pass argument to the script
# Code adapted from: https://stackoverflow.com/questions/56750826/how-to-use-dash-argument-in-powershell
if ( $MyInvocation.Line -eq "" ) {
  # when script is ran from a child process using -F
  # e.g pwsh -F ./run-tests.ps1 smoke/smoke-all.test.ts -- docs\smoke-all\2023\02\08\4272.qmd
  $customArgs = $MyInvocation.UnboundArguments
} elseif ($MyInvocation.InvocationName -eq '&') {
  # when script is called via call operator from another script
  # e.g & .\run-tests.ps1 @args
  # Use UnboundArguments directly as it contains the actual arguments passed
  $customArgs = $MyInvocation.UnboundArguments
} elseif ($MyInvocation.Line -match "^[.] '[^']*'") {
  # when script is ran from a child process using -command
  # e.g pwsh -command ". 'run-tests.ps1' smoke/smoke-all.test.ts -- docs\smoke-all\2023\02\08\4272.qmd"
  # This is what happens on GHA when using 'run: |' and 'shell: pwsh'
  $argList = ($MyInvocation.Line -replace "^[.] '[^']*'\s*" -split '[;|]')[0].Trim()
  # Extract the argument list from the invocation command line.

  # Use Invoke-Expression with a Write-Output call to parse the raw argument list,
  # performing evaluation and splitting it into an array:
  $customArgs = $argList ? @(Invoke-Expression "Write-Output -- $argList") : @()
} else {
  # When script is called from main process
  # e.g ./run-tests.ps1 smoke/smoke-all.test.ts -- docs\smoke-all\2023\02\08\4272.qmd
  $argList = ($MyInvocation.Line -replace ('^.*' + [regex]::Escape($MyInvocation.InvocationName)) -split '[;|]')[0].Trim()
  # Extract the argument list from the invocation command line.

  # Use Invoke-Expression with a Write-Output call to parse the raw argument list,
  # performing evaluation and splitting it into an array:
  $customArgs = $argList ? @(Invoke-Expression "Write-Output -- $argList") : @()
}

# Check if keep-outputs mode or agent mode is enabled and filter it from arguments
$KEEP_OUTPUTS = $false
$AGENT_MODE = $false
$FILTERED_CUSTOM_ARGS = @()
foreach ($arg in $customArgs) {
  if ($arg -eq "--keep-outputs" -or $arg -eq "-k") {
    $KEEP_OUTPUTS = $true
  } elseif ($arg -eq "--agent") {
    $AGENT_MODE = $true
  } else {
    $FILTERED_CUSTOM_ARGS += $arg
  }
}
$customArgs = $FILTERED_CUSTOM_ARGS

if ($KEEP_OUTPUTS) {
  $env:QUARTO_TEST_KEEP_OUTPUTS = "true"
  Write-Host "> Keep outputs mode enabled - test artifacts will not be deleted"
}

## Short version syntax to run smoke-all.test.ts
## Only use if different than ./run-test.ps1 ./smoke/smoke-all.test.ts
If ($customArgs[0] -notlike "*smoke-all.test.ts") {

  $SMOKE_ALL_TEST_FILE="./smoke/smoke-all.test.ts"
  # Check file argument
  $SMOKE_ALL_FILES=@()
  $TESTS_TO_RUN=@()

  ForEach ($file in $customArgs) {
    $filename=$(Split-Path -Path $file -Leaf)

    If ($filename -match "^[^_].*[.]qmd$" -Or $filename -match "^[^_].*[.]ipynb$" -Or $filename -match "^[^_].*[.]md$") {
      $SMOKE_ALL_FILES+=$file
    } elseif ($file -Like "*.ts") {
      $TESTS_TO_RUN+=$file
    } else {
      Write-Host -ForegroundColor red "#### ERROR"
      Write-Host -ForegroundColor red "Only .ts, or .qmd, .md and .ipynb passed to smoke-all.test.ts are accepted (file starting with _ are ignored)."
      Write-Host -ForegroundColor red "####"
      Exit 1
    }
  }

  If ($SMOKE_ALL_FILES.count -ne 0) {
    if ($TESTS_TO_RUN.count -ne 0) {
      Write-Host "#### WARNING"
      Write-Host "  When passing .qmd, .md and/or .ipynb, only ./smoke/smoke-all.test.ts will be run. Other tests files are ignored."
      Write-Host "  Ignoring $($TESTS_TO_RUN -join ' ')"
      Write-Host "####"
    }
    $TESTS_TO_RUN= @("${SMOKE_ALL_TEST_FILE}", "--") + $SMOKE_ALL_FILES
  }

} else {
  $TESTS_TO_RUN=$customArgs
}

# Binary mode defaults to smoke tests; other compatible suites are explicit.
If (-not [string]::IsNullOrEmpty($Env:QUARTO_TEST_BIN) -and $TESTS_TO_RUN.count -eq 0 -and $customArgs.count -eq 0) {
  $TESTS_TO_RUN = @("smoke/")
  Write-Host "> BINARY MODE: defaulting to smoke/ tests (pass a path explicitly to run others, e.g. integration/playwright-tests.test.ts)"
}

# ---- Running tests with Deno -------

$DENO_ARGS = @()
$DENO_ARGS += "test"
$DENO_ARGS += -split $QUARTO_DENO_OPTIONS
# Allow to pass some more options - empty by default
If ($QUARTO_DENO_EXTRA_OPTIONS -ne $null) { 
  $DENO_ARGS += -split $QUARTO_DENO_EXTRA_OPTIONS
}
$DENO_ARGS += -split $QUARTO_IMPORT_MAP_ARG
If ($AGENT_MODE) {
  $DENO_ARGS += "--reporter=dot"
}
$DENO_ARGS += $TESTS_TO_RUN

# Point Quarto at the R of the rig project in tests/ (rproj.toml): the
# .rvenv wrapper sets the locked R version and package library itself, so
# every R process a test starts gets them, whatever its working directory.
$QUARTO_RVENV = Join-Path $QUARTO_ROOT "tests" ".rvenv"
$QUARTO_RVENV_BIN = Join-Path $QUARTO_RVENV "bin"
$QUARTO_R_ENV = @{}
If ((Test-Path (Join-Path $QUARTO_RVENV_BIN "Rscript.exe")) -or (Test-Path (Join-Path $QUARTO_RVENV_BIN "Rscript"))) {
  $QUARTO_R_ENV.QUARTO_R = $QUARTO_RVENV_BIN
} elseif (Test-Path $QUARTO_RVENV_BIN) {
  # Endpoint security software can quarantine the wrapper executables rig
  # builds for each project. Do what the wrapper does instead: set the
  # project's library variables and use the R recorded in rvenv.cfg.
  $R_BINARY_LINE = Select-String -Path (Join-Path $QUARTO_RVENV "rvenv.cfg") -Pattern '^\s*r-binary\s*=\s*(.+?)\s*$' -ErrorAction SilentlyContinue | Select-Object -First 1
  If ($R_BINARY_LINE) {
    $QUARTO_R_ENV = @{
      QUARTO_R       = Split-Path $R_BINARY_LINE.Matches[0].Groups[1].Value
      RVENV          = $QUARTO_RVENV
      R_LIBS_USER    = Join-Path $QUARTO_RVENV "lib"
      R_LIBS         = $null
      R_LIBS_SITE    = "/nonexistent/rvenv-no-site"
      R_REPOSITORIES = Join-Path $QUARTO_RVENV "etc" "repositories"
    }
    Write-Host "> No Rscript.exe in $QUARTO_RVENV_BIN (removed by antivirus?), using R from $($QUARTO_R_ENV.QUARTO_R) with the project library" -ForegroundColor Yellow
  } else {
    Write-Host "> No Rscript.exe in $QUARTO_RVENV_BIN and no r-binary in rvenv.cfg, using R from QUARTO_R, R_HOME or PATH" -ForegroundColor Yellow
  }
} elseif ($VERBOSE_MODE) {
  Write-Host "> No rig project environment at $QUARTO_RVENV_BIN, using R from QUARTO_R, R_HOME or PATH"
}
$OLD_QUARTO_R_ENV = @{}
foreach ($name in $QUARTO_R_ENV.Keys) {
  $OLD_QUARTO_R_ENV[$name] = [Environment]::GetEnvironmentVariable($name)
  [Environment]::SetEnvironmentVariable($name, $QUARTO_R_ENV[$name])
}
if ($VERBOSE_MODE -and $QUARTO_R_ENV.QUARTO_R) {
  Write-Host "> Using R from " -NoNewline; Write-Host "$($Env:QUARTO_R)" -ForegroundColor Blue;
}

# Activate python virtualenv
# set QUARTO_TESTS_FORCE_NO_VENV env var to not activate the virtualenv located in the project
# QUARTO_TESTS_FORCE_NO_PIPENV is there for backward compatibility
If ($null -eq $Env:QUARTO_TESTS_FORCE_NO_VENV -and $null -ne $Env:QUARTO_TESTS_FORCE_NO_PIPENV) {
  $Env:QUARTO_TESTS_FORCE_NO_VENV = $Env:QUARTO_TESTS_FORCE_NO_PIPENV
}
$QUARTO_VENV_ACTIVATE = Join-Path $QUARTO_ROOT "tests" ".venv/Scripts/activate.ps1"
If ($null -eq $Env:QUARTO_TESTS_FORCE_NO_VENV -and (Test-Path $QUARTO_VENV_ACTIVATE)) {
  # Save possible activated virtualenv for later restauration
  $OLD_VIRTUAL_ENV=$VIRTUAL_ENV
  if ($VERBOSE_MODE) {
    Write-Host "> Activating virtualenv from .venv for Python tests in Quarto"
  }
  . $QUARTO_VENV_ACTIVATE
  if ($VERBOSE_MODE) {
    Write-Host "> Using Python from " -NoNewline; Write-Host "$((gcm python).Source)" -ForegroundColor Blue;
    Write-Host "> VIRTUAL_ENV: " -NoNewline; Write-Host "$($env:VIRTUAL_ENV)" -ForegroundColor Blue;
  }
  $quarto_venv_activated = $true
} elseif ($null -eq $Env:QUARTO_TESTS_FORCE_NO_VENV -and $VERBOSE_MODE) {
  Write-Host "> No virtualenv found at $QUARTO_VENV_ACTIVATE, using Python from PATH"
}


if ($VERBOSE_MODE) {
  Write-Host "> Running tests with `"$QUARTO_DENO $DENO_ARGS`" "
}

& $QUARTO_DENO $DENO_ARGS

$SUCCESS = $?
$DENO_EXIT_CODE = $LASTEXITCODE

# Add Coverage handling

foreach ($name in $OLD_QUARTO_R_ENV.Keys) {
  # Set-Item removes the variable when the saved value is $null;
  # SetEnvironmentVariable would leave it defined as an empty string.
  Set-Item -Path "Env:$name" -Value $OLD_QUARTO_R_ENV[$name]
}
Remove-Variable QUARTO_R_ENV, OLD_QUARTO_R_ENV

If($quarto_venv_activated) {
  if ($VERBOSE_MODE) {
    Write-Host "> Exiting virtualenv activated for tests"
  }
  deactivate
  if ($VERBOSE_MODE) {
    Write-Host "> Using Python from " -NoNewline; Write-Host "$((gcm python).Source)" -ForegroundColor Blue;
    Write-Host "> VIRTUAL_ENV: " -NoNewline; Write-Host "$($env:VIRTUAL_ENV)" -ForegroundColor Blue;
  }
  Remove-Variable quarto_venv_activated
}
If($null -ne $OLD_VIRTUAL_ENV) {
  if ($VERBOSE_MODE) {
    Write-Host "> Reactivating original virtualenv"
  }
  . "$OLD_VIRTUAL_ENV/Scripts/activate.ps1"
  if ($VERBOSE_MODE) {
    Write-Host "> New Python from " -NoNewline; Write-Host "$((gcm python).Source)" -ForegroundColor Blue;
    Write-Host "> VIRTUAL_ENV: " -NoNewline; Write-Host "$($env:VIRTUAL_ENV)" -ForegroundColor Blue;
  }
  Remove-Variable OLD_VIRTUAL_ENV
}

Exit $DENO_EXIT_CODE
