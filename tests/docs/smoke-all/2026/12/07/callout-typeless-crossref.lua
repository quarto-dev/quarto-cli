function Pandoc(doc)
  local callout = quarto.Callout({ content = pandoc.Para("Body."), attr = pandoc.Attr("nte-typeless") })
  table.insert(doc.blocks, callout)
  return doc
end
