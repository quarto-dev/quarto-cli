function Pandoc(doc)
  local callout = quarto.Callout({ content = pandoc.Para("Body.") })
  table.insert(doc.blocks, callout)
  return doc
end
