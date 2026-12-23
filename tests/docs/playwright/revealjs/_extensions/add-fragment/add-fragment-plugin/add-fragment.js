// A plugin that adds a fragment without an index during its init.
window.AddFragment = function () {
  return {
    id: "AddFragment",
    init: function (deck) {
      deck
        .getRevealElement()
        .querySelectorAll(".add-fragment")
        .forEach(function (el) {
          el.classList.add("fragment");
          el.setAttribute("data-probe", "added");
        });
    },
  };
};
