console.log("failing-postrender post-render");
Deno.writeTextFileSync("post-render-ran.txt", "yes");
Deno.exit(1);
