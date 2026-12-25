-- Put two images in the same Plain. Only the original image has fig-alt.
function Figure(fig)
  if fig.identifier == "fig-inline" then
    local inlines = fig.content[1].content
    inlines:insert(1, pandoc.Space())
    inlines:insert(1, pandoc.Image({}, "img/surus.jpg"))
    return fig
  end
end
