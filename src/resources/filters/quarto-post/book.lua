-- book.lua
-- Copyright (C) 2020-2022 Posit Software, PBC

local authors = require 'modules/authors'
local license = require 'modules/license'

--- Removes notes and links
local function clean (inlines)
  -- this is in post, so it's after render, so we don't need to worry about
  -- custom ast nodes
  return _quarto.traverser(inlines, {
    traverse = 'topdown',
    Note = function (_) return {}, false end,
    Link = function (link) return link.content end,
  })
end

--- Creates an Inlines singleton containing the raw LaTeX.
local function l(text)
  return pandoc.Inlines{pandoc.RawInline('latex', text)}
end

-- The index can supply both the book title page and a preface. A byline
-- with links or affiliations adds information beyond the cover's names.
local function repeatsBookByline(byAuthor, typst)
  local cover = quarto.metadata.get(typst and 'by-author' or 'author')
  if not cover or #cover ~= #byAuthor then
    return false
  end
  for i, author in ipairs(byAuthor) do
    if author.url or author.affiliations then
      return false
    end
    local name = author.name and author.name.literal
    local coverName = cover[i]
    if typst then
      coverName = coverName.name and coverName.name.literal
    end
    if not name or not coverName or pandoc.Inlines(name) ~= pandoc.Inlines(coverName) then
      return false
    end
  end
  return true
end

-- inject metadata
function quartoBook()
  return {
    Header = function(el) 
      if (quarto.doc.is_format("pdf") and param("single-file-book", false)) then
          -- Works around https://github.com/jgm/pandoc/issues/1632
          -- See https://github.com/quarto-dev/quarto-cli/issues/2412
          if el.level <= 2 and el.classes:includes 'unnumbered' then
            local title = clean(el.content)
            local secmark = el.level == 1
              and l'\\markboth{' .. title .. l'}{' .. title .. l'}'
              or l'\\markright{' .. title .. l'}' -- subsection, keep left mark unchanged
            return {el, secmark}
          end
      end
    end,
    CodeBlock = function(el)

      -- If this is a title block cell, we should render it
      -- using the template
      if el.attr.classes:includes('quarto-title-block') then

        -- Chapter front matter bypasses the document's author normalization.
        local meta = pandoc.read(el.text, 'markdown').meta
        meta.authors = meta.authors or meta.author
        local bookAffiliations = quarto.metadata.get('affiliations')
        local processedMeta = authors.processAuthorMeta(meta, bookAffiliations) or meta

        -- process license information for the book
        processedMeta = license.processLicenseMeta(processedMeta)

        -- Suppress duplicate output only after resolving author references.
        local noTitlePage = quarto.format.isEpubOutput() and PANDOC_WRITER_OPTIONS.epub_title_page == false
        if el.attributes['book-index'] == 'true' and not noTitlePage then
          local typst = quarto.format.isTypstOutput()
          if processedMeta['by-author'] and repeatsBookByline(processedMeta['by-author'], typst) then
            processedMeta['by-author'] = nil
          end
          -- The Typst book cover does not print the date.
          if not typst and el.attributes['book-date'] == 'true' then
            processedMeta.date = nil
          end
        end

        -- read the title block template
        local template = el.attr.attributes['template']
        local renderedBlocks = compileTemplate(template, processedMeta)

        if #renderedBlocks ~= 0 then
          local emptyLine = pandoc.LineBreak()
          renderedBlocks:insert(emptyLine)
        end 

        return renderedBlocks
      end
    end
  }
end

