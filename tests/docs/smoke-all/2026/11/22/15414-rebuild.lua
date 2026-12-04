function Callout(callout)
  callout.title = "Rebuilt"
  local rebuilt = quarto.Callout(callout)
  return rebuilt
end
