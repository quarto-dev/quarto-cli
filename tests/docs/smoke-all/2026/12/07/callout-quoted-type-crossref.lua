function Pandoc(doc)
  local callout = quarto.Callout({ type = 'say"hi', content = pandoc.Para("Body."), attr = pandoc.Attr("nte-quoted") })
  table.insert(doc.blocks, callout)
  return doc
end
