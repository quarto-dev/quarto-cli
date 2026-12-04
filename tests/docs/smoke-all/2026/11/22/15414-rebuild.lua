function Callout(callout)
  callout.title = "Rebuilt"
  if callout.type == "note" then
    -- inherit the document's callout-appearance
    callout.appearance = nil
  end
  local rebuilt = quarto.Callout(callout)
  return rebuilt
end
