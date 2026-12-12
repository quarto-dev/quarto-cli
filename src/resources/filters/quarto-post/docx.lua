-- docx.lua
-- Copyright (C) 2023 Posit Software, PBC
--
-- renders AST nodes to docx

function calloutDocx(node)
  local writer = PANDOC_WRITER_OPTIONS
  local keepEmptyParagraphs = tcontains(writer.extensions, "empty_paragraphs")

  local function lastEnding(items, endingOf, first)
    local hasTrailingBookmark = false
    for i = #items, first or 1, -1 do
      local ending, bookmarked = endingOf(items[i])
      hasTrailingBookmark = hasTrailingBookmark or bookmarked
      if ending then
        return ending, hasTrailingBookmark
      end
    end
    return nil, hasTrailingBookmark
  end

  local blockEnding
  local function blocksEnding(blocks, first)
    return lastEnding(blocks, blockEnding, first)
  end

  local function taskItemMarker(item)
    local first = item[1]
    if first and (first.t == "Plain" or first.t == "Para") then
      local marker, separator = first.content[1], first.content[2]
      return marker and marker.t == "Str" and (marker.text == "☐" or marker.text == "☒") and
        (not separator or separator.t == "Space")
    end
  end

  blockEnding = function(block)
    if is_regular_node(block, "Div") or block.t == "BlockQuote" then
      local ending, bookmarked = blocksEnding(block.content)
      return ending, bookmarked or (block.t == "Div" and block.identifier ~= "")
    elseif block.t == "BulletList" or block.t == "OrderedList" then
      -- Pandoc strips task markers only when every item is a task.
      local items = block.content
      if block.t == "BulletList" and not keepEmptyParagraphs and
        not items:find_if(function(item) return not taskItemMarker(item) end) then
        return lastEnding(items, function(item)
          return blocksEnding(item, #item[1].content <= 2 and 2 or 1)
        end)
      end
      return lastEnding(items, blocksEnding)
    elseif block.t == "DefinitionList" then
      return lastEnding(block.content, function(item)
        local ending, bookmarked = lastEnding(item[2], blocksEnding)
        if not ending and (#item[1] > 0 or keepEmptyParagraphs) then
          ending = "paragraph"
        end
        return ending, bookmarked
      end)
    elseif block.t == "Table" then
      local ending, bookmarked
      if writer.table_caption_position == "below" then
        ending, bookmarked = blocksEnding(block.caption.long)
      end
      return ending or "table", bookmarked or block.identifier ~= ""
    elseif block.t == "Para" or block.t == "Plain" then
      if #block.content > 0 or keepEmptyParagraphs then
        return "paragraph"
      end
    elseif block.t == "RawBlock" then
      if block.format == "openxml" then
        return block.text:match("</w:tbl>%s*$") and "table" or "other"
      end
    else
      return "other"
    end
  end

  local function closeCalloutTable(calloutContents, contents, preserveFallback)
    local ending, endsWithBookmark = blocksEnding(contents)

    -- Word needs a paragraph after a nested table. Keep the default
    -- appearance's fallback for other endings that may lack a paragraph.
    if ending == "table" or (preserveFallback and (ending ~= "paragraph" or endsWithBookmark)) then
      calloutContents:insert(pandoc.RawBlock("openxml", "<w:p/>"))
    end
    calloutContents:insert(pandoc.RawBlock("openxml", [[
      </w:tc>
      </w:tr>
    </w:tbl>
    ]]))
  end

  local function calloutDocxDefault(node, type, hasIcon)
    local title = quarto.utils.as_inlines(node.title)
    local color = _quarto.modules.callouts.htmlColorForType(type)
    local backgroundColor = _quarto.modules.callouts.htmlBackgroundColorForType(type)
  
    local tablePrefix = [[
      <w:tbl>
      <w:tblPr>
        <w:tblStyle w:val="Table" />
        <w:tblLook w:firstRow="0" w:lastRow="0" w:firstColumn="0" w:lastColumn="0" w:noHBand="0" w:noVBand="0" w:val="0000" />
        <w:tblBorders>  
          <w:top w:val="single" w:sz="4" w:space="0" w:color="$color"/>  
          <w:left w:val="single" w:sz="24" w:space="0" w:color="$color"/>  
          <w:bottom w:val="single" w:sz="4" w:space="0" w:color="$color"/>  
          <w:right w:val="single" w:sz="4" w:space="0" w:color="$color"/>  
        </w:tblBorders> 
        <w:tblCellMar>
          <w:left w:w="144" w:type="dxa" />
          <w:right w:w="144" w:type="dxa" />
        </w:tblCellMar>
        <w:tblLook w:firstRow="0" w:lastRow="0" w:firstColumn="0" w:lastColumn="0" w:noHBand="0" w:noVBand="0" w:val="0000" />
      </w:tblPr>
      <w:tr>
        <w:trPr>
          <w:cantSplit/>
        </w:trPr>
        <w:tc>
          <w:tcPr>
            <w:shd w:color="auto" w:fill="$background" w:val="clear"/>
            <w:tcMar>
              <w:top w:w="92" w:type="dxa" />
              <w:bottom w:w="92" w:type="dxa" />
            </w:tcMar>
          </w:tcPr>
    ]]
    local calloutContents = pandoc.List({
      pandoc.RawBlock("openxml", tablePrefix:gsub('$background', backgroundColor):gsub('$color', color)),
    })
  
    -- Create a title if there isn't already one
    if pandoc.utils.stringify(title) == "" then
      title = quarto.utils.as_inlines(pandoc.Plain(_quarto.modules.callouts.displayName(node.type)))
    end
  
    -- add the image to the title, if needed
    local calloutImage = _quarto.modules.callouts.docxCalloutImage(type);
    if hasIcon and calloutImage ~= nil then
      -- Create a paragraph with the icon, spaces, and text
      local image_title = pandoc.List({
          pandoc.RawInline("openxml", '<w:pPr>\n<w:spacing w:before="0" w:after="0" />\n<w:textAlignment w:val="center"/>\n</w:pPr>'), 
          calloutImage,
          pandoc.Space(), 
          pandoc.Space()})
      tappend(image_title, title)
      calloutContents:insert(pandoc.Para(image_title))
    else
      local titleRaw = _quarto.modules.openxml.openXmlPara(pandoc.Para(title), 'w:before="16" w:after="16"')
      calloutContents:insert(titleRaw)  
    end
  
    
    -- end the title row and start the body row
    local tableMiddle = [[
        </w:tc>
      </w:tr>
      <w:tr>
        <w:trPr>
          <w:cantSplit/>
        </w:trPr>
        <w:tc> 
        <w:tcPr>
          <w:tcMar>
            <w:top w:w="108" w:type="dxa" />
            <w:bottom w:w="108" w:type="dxa" />
          </w:tcMar>
        </w:tcPr>
  
    ]]
    calloutContents:insert(pandoc.Div(pandoc.RawBlock("openxml", tableMiddle)))  
  
    -- the main contents of the callout
    local contents = quarto.utils.as_blocks(node.content)
  
    -- ensure there are no nested callouts
    if contents:find_if(function(el) 
      return is_regular_node(el, "Div") and el.attr.classes:find_if(_quarto.modules.classpredicates.isDocxCallout) ~= nil 
    end) ~= nil then
      fail("Found a nested callout in the document. Please fix this issue and try again.")
    end
    
    -- remove padding from existing content and add it
    _quarto.modules.openxml.removeParagraphPadding(contents)
    tappend(calloutContents, contents)
  
    closeCalloutTable(calloutContents, contents, true)
  
    -- return the callout
    local callout = pandoc.Div(calloutContents, pandoc.Attr("", {"docx-callout"}))
    return callout
  end
  
  
  local function calloutDocxSimple(node, type, hasIcon) 
    local color = _quarto.modules.callouts.htmlColorForType(type)
    local title = quarto.utils.as_inlines(node.title)
  
    local tablePrefix = [[
      <w:tbl>
      <w:tblPr>
        <w:tblStyle w:val="Table" />
        <w:tblInd w:w="164" w:type="dxa" />
        <w:tblBorders>  
          <w:left w:val="single" w:sz="24" w:space="0" w:color="$color"/>  
        </w:tblBorders> 
        <w:tblCellMar>
          <w:left w:w="0" w:type="dxa" />
          <w:right w:w="0" w:type="dxa" />
        </w:tblCellMar>
        <w:tblLook w:firstRow="0" w:lastRow="0" w:firstColumn="0" w:lastColumn="0" w:noHBand="0" w:noVBand="0" w:val="0000" />
      </w:tblPr>
      <w:tblGrid>
        <w:gridCol w:w="7920" />
      </w:tblGrid>    
      <w:tr>
        <w:trPr>
          <w:cantSplit/>
        </w:trPr>
        <w:tc>
    ]]
  
    local prefix = pandoc.List({
      pandoc.RawBlock("openxml", tablePrefix:gsub('$color', color)),
    })
  
    local calloutImage = _quarto.modules.callouts.docxCalloutImage(type)
    if hasIcon and calloutImage ~= nil then
      local imagePara = pandoc.Para({
        pandoc.RawInline("openxml", '<w:pPr>\n<w:spacing w:before="0" w:after="8" />\n<w:jc w:val="center" />\n</w:pPr>'), calloutImage})
      prefix:insert(pandoc.RawBlock("openxml", '<w:tcPr><w:tcMar><w:left w:w="144" w:type="dxa" /><w:right w:w="144" w:type="dxa" /></w:tcMar></w:tcPr>'))
      prefix:insert(imagePara)
      prefix:insert(pandoc.RawBlock("openxml",  "</w:tc>\n<w:tc>"))
    else     
      prefix:insert(pandoc.RawBlock("openxml", '<w:tcPr><w:tcMar><w:left w:w="144" w:type="dxa" /></w:tcMar></w:tcPr>'))
    end
  
    local calloutContents = pandoc.List({})
    tappend(calloutContents, prefix)
  
    -- deal with the title, if present
    if title ~= nil then
      local titlePara = pandoc.Para(pandoc.Strong(title))
      calloutContents:insert(_quarto.modules.openxml.openXmlPara(titlePara, 'w:before="16" w:after="64"'))
    end
    
    -- convert to open xml paragraph
    local contents = pandoc.List({}) -- use as pandoc.List() for find_if
    contents:extend(quarto.utils.as_blocks(node.content))
    _quarto.modules.openxml.removeParagraphPadding(contents)
    
    -- ensure there are no nested callouts
    if contents:find_if(function(el) 
      return is_regular_node(el, "Div") and el.attr.classes:find_if(_quarto.modules.classpredicates.isDocxCallout) ~= nil 
    end) ~= nil then
      fail("Found a nested callout in the document. Please fix this issue and try again.")
    end
  
    tappend(calloutContents, contents)
    closeCalloutTable(calloutContents, contents, false)
  
    local callout = pandoc.Div(calloutContents, pandoc.Attr("", {"docx-callout"}))
    return callout
  end
  
  node = _quarto.modules.callouts.decorate_callout_title_with_crossref(node)
  local type = node.type
  local appearance = node.appearance
  local hasIcon = node.icon 

  if appearance == _quarto.modules.constants.kCalloutAppearanceDefault then
    return calloutDocxDefault(node, type, hasIcon)
  else
    return calloutDocxSimple(node, type, hasIcon)
  end
end

-- The DOCX writer uses Image.caption for the picture description. Apply
-- fig-alt after layout has extracted the visible figure caption.
function render_docx_fixups()
  if not _quarto.format.isDocxOutput() then
    return {}
  end
  return {
    Image = function(image)
      local alt = image.attributes[kFigAlt] or image.attributes["alt"]
      if alt ~= nil then
        image.caption = pandoc.Inlines{pandoc.Str(alt)}
        image.attributes[kFigAlt] = nil
        return image
      end
    end
  }
end
