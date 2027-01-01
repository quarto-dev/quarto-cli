const headroomChanged = new CustomEvent("quarto-hrChanged", {
  detail: {},
  bubbles: true,
  cancelable: false,
  composed: false,
});

// Moves focus to the first element after the announcement bar, in document
// order, that takes keyboard focus, or to <main> when there is none. The bar
// is in the fixed header, so it can be dismissed from anywhere on the page:
// moving focus does not scroll.
const announceFocusNext = (annEl) => {
  // Elements that may take focus. Whether one can (it may be hidden, disabled
  // or inert) is left to the browser: focus() does nothing on an element that
  // cannot take focus, so move on to the next.
  const candidates = window.document.querySelectorAll(
    "a[href], area[href], button, input, select, textarea, iframe, summary, " +
      "[tabindex], [contenteditable]"
  );
  for (const candidate of candidates) {
    if (
      candidate.tabIndex < 0 ||
      annEl.contains(candidate) ||
      !(
        annEl.compareDocumentPosition(candidate) &
        Node.DOCUMENT_POSITION_FOLLOWING
      )
    ) {
      continue;
    }
    candidate.focus({ preventScroll: true });
    if (window.document.activeElement === candidate) {
      return;
    }
  }
  const mainEl = window.document.querySelector("main");
  if (mainEl) {
    if (!mainEl.hasAttribute("tabindex")) {
      mainEl.setAttribute("tabindex", "-1");
    }
    mainEl.focus({ preventScroll: true });
  }
};

const announceDismiss = () => {
  const annEl = window.document.getElementById("quarto-announcement");
  if (annEl) {
    // Removing the bar takes the focused dismiss button with it, and focus
    // falls back to <body>: keyboard and screen reader users would start
    // again from the top of the page. Move focus past the bar first (#15439).
    if (annEl.contains(window.document.activeElement)) {
      // Move focus just after this event, not during it: moved inside a click
      // that came from the Enter key, WebKit sometimes scrolled the page to
      // the newly focused control, despite preventScroll. A marker keeps the
      // bar's place, so "after the bar" still means something.
      const marker = window.document.createComment("");
      annEl.replaceWith(marker);
      window.setTimeout(() => {
        // Unless the user has already moved focus somewhere themselves.
        const active = window.document.activeElement;
        if (!active || active === window.document.body) {
          announceFocusNext(marker);
        }
        marker.remove();
      }, 0);
    } else {
      annEl.remove();
    }

    const annId = annEl.getAttribute("data-announcement-id");
    try {
      window.localStorage.setItem(`quarto-announce-${annId}`, "true");
    } catch (e) {
      // The browser blocks site storage: the bar stays dismissed for this page view only.
    }
  }
};

const announceRegister = () => {
  const annEl = window.document.getElementById("quarto-announcement");
  if (annEl) {
    const annId = annEl.getAttribute("data-announcement-id");
    let isDismissed = false;
    try {
      isDismissed =
        window.localStorage.getItem(`quarto-announce-${annId}`) || false;
    } catch (e) {
      // The browser blocks site storage: show the announcement.
    }
    if (isDismissed) {
      announceDismiss();
      return;
    } else {
      annEl.classList.remove("hidden");
    }

    const actionEl = annEl.querySelector(".quarto-announcement-action");
    if (actionEl) {
      actionEl.addEventListener("click", function (e) {
        e.preventDefault();
        // Hide the bar immediately
        announceDismiss();
      });
    }
  }
};

window.document.addEventListener("DOMContentLoaded", function () {
  let init = false;

  announceRegister();

  // Manage the back to top button, if one is present.
  let lastScrollTop = window.pageYOffset || document.documentElement.scrollTop;
  const scrollDownBuffer = 5;
  const scrollUpBuffer = 35;
  const btn = document.getElementById("quarto-back-to-top");
  const hasFocus = () => document.activeElement === btn;
  // If the button has focus, wait until blur to hide or conceal it.
  let deferredState = null;
  // At the top of the page, remove the button from the tab order.
  const hideBackToTop = () => {
    if (hasFocus()) {
      deferredState = hideBackToTop;
      return;
    }
    deferredState = null;
    btn.classList.remove("quarto-back-to-top-concealed");
    btn.style.display = "none";
  };
  // Invisible and not clickable, but still rendered: a hidden element cannot
  // take focus, so Tab would skip it. It is revealed when it gets focus.
  const concealBackToTop = () => {
    if (hasFocus()) {
      deferredState = concealBackToTop;
      return;
    }
    deferredState = null;
    btn.style.display = "inline-block";
    btn.classList.add("quarto-back-to-top-concealed");
  };
  const showBackToTop = () => {
    deferredState = null;
    btn.style.display = "inline-block";
    btn.classList.remove("quarto-back-to-top-concealed");
  };
  if (btn) {
    btn.addEventListener("blur", () => deferredState?.());
    btn.addEventListener("click", function () {
      window.scrollTo(0, 0);
      // Focus the body so the next Tab starts at the top of the page.
      const body = document.body;
      if (!body.hasAttribute("tabindex")) {
        body.setAttribute("tabindex", "-1");
        body.addEventListener(
          "blur",
          () => body.removeAttribute("tabindex"),
          { once: true }
        );
      }
      body.focus({ preventScroll: true });
    });
    window.document.addEventListener(
      "scroll",
      function () {
        const currentScrollTop =
          window.pageYOffset || document.documentElement.scrollTop;

        if (currentScrollTop - scrollDownBuffer > lastScrollTop) {
          concealBackToTop();
          lastScrollTop = currentScrollTop <= 0 ? 0 : currentScrollTop;
        } else if (currentScrollTop < lastScrollTop - scrollUpBuffer) {
          showBackToTop();
          lastScrollTop = currentScrollTop <= 0 ? 0 : currentScrollTop;
        }

        // Show the button at the bottom, hides it at the top
        if (currentScrollTop <= 0) {
          hideBackToTop();
        } else if (
          window.innerHeight + currentScrollTop >=
          // 1px tolerance: sub-pixel scroll positions (e.g. Firefox) can
          // stop a fraction short of the document height at the bottom
          document.documentElement.scrollHeight - 1
        ) {
          showBackToTop();
        }
      },
      false
    );
  }

  function throttle(func, wait) {
    var timeout;
    return function () {
      const context = this;
      const args = arguments;
      const later = function () {
        clearTimeout(timeout);
        timeout = null;
        func.apply(context, args);
      };

      if (!timeout) {
        timeout = setTimeout(later, wait);
      }
    };
  }

  function headerOffset() {
    // Set an offset if there is are fixed top navbar
    const headerEl = window.document.querySelector("header.fixed-top");
    if (headerEl) {
      return headerEl.clientHeight;
    } else {
      return 0;
    }
  }

  function footerOffset() {
    const footerEl = window.document.querySelector("footer.footer");
    if (footerEl) {
      return footerEl.clientHeight;
    } else {
      return 0;
    }
  }

  function dashboardOffset() {
    const dashboardNavEl = window.document.getElementById(
      "quarto-dashboard-header"
    );
    if (dashboardNavEl !== null) {
      return dashboardNavEl.clientHeight;
    } else {
      return 0;
    }
  }

  function updateDocumentOffsetWithoutAnimation() {
    updateDocumentOffset(false);
  }

  function updateDocumentOffset(animated) {
    // set body offset
    const topOffset = headerOffset();
    const bodyOffset = topOffset + footerOffset() + dashboardOffset();
    const bodyEl = window.document.body;
    bodyEl.setAttribute("data-bs-offset", topOffset);
    bodyEl.style.paddingTop = topOffset + "px";

    // deal with sidebar offsets
    const sidebars = window.document.querySelectorAll(
      ".sidebar, .headroom-target"
    );
    sidebars.forEach((sidebar) => {
      if (!animated) {
        sidebar.classList.add("notransition");
        // Remove the no transition class after the animation has time to complete
        setTimeout(function () {
          sidebar.classList.remove("notransition");
        }, 201);
      }

      if (window.Headroom && sidebar.classList.contains("sidebar-unpinned")) {
        sidebar.style.top = "0";
        sidebar.style.maxHeight = "100vh";
      } else {
        sidebar.style.top = topOffset + "px";
        sidebar.style.maxHeight = "calc(100vh - " + topOffset + "px)";
      }
    });

    // allow space for footer
    const mainContainer = window.document.querySelector(".quarto-container");
    if (mainContainer) {
      mainContainer.style.minHeight = "calc(100vh - " + bodyOffset + "px)";
    }

    // link offset
    let linkStyle = window.document.querySelector("#quarto-target-style");
    if (!linkStyle) {
      linkStyle = window.document.createElement("style");
      linkStyle.setAttribute("id", "quarto-target-style");
      window.document.head.appendChild(linkStyle);
    }
    while (linkStyle.firstChild) {
      linkStyle.removeChild(linkStyle.firstChild);
    }
    if (topOffset > 0) {
      linkStyle.appendChild(
        window.document.createTextNode(`
      section:target::before {
        content: "";
        display: block;
        height: ${topOffset}px;
        margin: -${topOffset}px 0 0;
      }`)
      );
    }
    if (init) {
      window.dispatchEvent(headroomChanged);
    }
    init = true;
  }

  // initialize headroom
  var header = window.document.querySelector("#quarto-header");
  if (header && window.Headroom) {
    const headroom = new window.Headroom(header, {
      tolerance: 5,
      onPin: function () {
        const sidebars = window.document.querySelectorAll(
          ".sidebar, .headroom-target"
        );
        sidebars.forEach((sidebar) => {
          sidebar.classList.remove("sidebar-unpinned");
        });
        updateDocumentOffset();
      },
      onUnpin: function () {
        const sidebars = window.document.querySelectorAll(
          ".sidebar, .headroom-target"
        );
        sidebars.forEach((sidebar) => {
          sidebar.classList.add("sidebar-unpinned");
        });
        updateDocumentOffset();
      },
    });
    headroom.init();

    let frozen = false;
    window.quartoToggleHeadroom = function () {
      if (frozen) {
        headroom.unfreeze();
        frozen = false;
      } else {
        headroom.freeze();
        frozen = true;
      }
    };
  }

  window.addEventListener(
    "hashchange",
    function (e) {
      if (
        getComputedStyle(document.documentElement).scrollBehavior !== "smooth"
      ) {
        window.scrollTo(0, window.pageYOffset - headerOffset());
      }
    },
    false
  );

  // Observe size changed for the header
  const headerEl = window.document.querySelector("header.fixed-top");
  if (headerEl && window.ResizeObserver) {
    const observer = new window.ResizeObserver(() => {
      setTimeout(updateDocumentOffsetWithoutAnimation, 0);
    });
    observer.observe(headerEl, {
      attributes: true,
      childList: true,
      characterData: true,
    });
  } else {
    window.addEventListener(
      "resize",
      throttle(updateDocumentOffsetWithoutAnimation, 50)
    );
  }
  setTimeout(updateDocumentOffsetWithoutAnimation, 250);

  // fixup index.html links if we aren't on the filesystem
  if (window.location.protocol !== "file:") {
    const links = window.document.querySelectorAll("a");
    for (let i = 0; i < links.length; i++) {
      if (links[i].href) {
        links[i].dataset.originalHref = links[i].href;
        // only strip index.html at the end of the path (optionally followed
        // by a query or fragment) so that files like index.html.md
        // (alternate-format twins) are left alone (#14667)
        links[i].href = links[i].href.replace(/\/index\.html(?=[?#]|$)/, "/");
      }
    }

    // Fixup any sharing links that require urls
    // Append url to any sharing urls
    const sharingLinks = window.document.querySelectorAll(
      "a.sidebar-tools-main-item, a.quarto-navigation-tool, a.quarto-navbar-tools, a.quarto-navbar-tools-item"
    );
    for (let i = 0; i < sharingLinks.length; i++) {
      const sharingLink = sharingLinks[i];
      const href = sharingLink.getAttribute("href");
      if (href) {
        sharingLink.setAttribute(
          "href",
          href.replace("|url|", window.location.href)
        );
      }
    }

    // Scroll the active navigation item into view, if necessary
    const navSidebar = window.document.querySelector("nav#quarto-sidebar");
    if (navSidebar) {
      // Find the active item
      const activeItem = navSidebar.querySelector("li.sidebar-item a.active");
      if (activeItem) {
        // Wait for the scroll height and height to resolve by observing size changes on the
        // nav element that is scrollable
        const resizeObserver = new ResizeObserver((_entries) => {
          // The bottom of the element
          const elBottom = activeItem.offsetTop;
          const viewBottom = navSidebar.scrollTop + navSidebar.clientHeight;

          // The element height and scroll height are the same, then we are still loading
          if (viewBottom !== navSidebar.scrollHeight) {
            // Determine if the item isn't visible and scroll to it
            if (elBottom >= viewBottom) {
              navSidebar.scrollTop = elBottom;
            }

            // stop observing now since we've completed the scroll
            resizeObserver.unobserve(navSidebar);
          }
        });
        resizeObserver.observe(navSidebar);
      }
    }
  }
});
