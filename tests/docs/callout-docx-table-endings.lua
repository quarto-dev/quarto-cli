function Table(tbl)
  local caption = pandoc.utils.stringify(tbl.caption.long)
  if caption == "HTML-only caption." then
    tbl.caption.long = { pandoc.RawBlock("html", "<!-- HTML-only caption -->") }
    return tbl
  elseif caption == "Empty native caption." then
    tbl.caption.long = { pandoc.Plain({}) }
    return tbl
  end
end
