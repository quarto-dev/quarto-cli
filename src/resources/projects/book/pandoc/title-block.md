$-- Be very careful about whitespace in this document - line breaks are very meaningful
$-- and it is very easy to break the layout with poorly considered line breaks

$if(subtitle)$$subtitle$$endif$

$for(by-author)$
$if(by-author.url)$[$by-author.name.literal$]($by-author.url$)$else$$by-author.name.literal$$endif$$if(by-author.affiliations/first)$
 ($for(by-author.affiliations)$$if(it.url)$[$it.name$]($it.url$)$else$$it.name$$endif$$sep$, $endfor$)$endif$  $-- Two spaces for a Markdown line break.
$endfor$
$if(date)$$date$$endif$

$if(abstract)$$abstract$$endif$
