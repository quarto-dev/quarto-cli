import * as tabsets from "./tabsets/tabsets.js";
import * as scrollableRegions from "./scrollable-regions/scrollable-regions.js";

const sectionChanged = new CustomEvent("quarto-sectionChanged", {
  detail: {},
  bubbles: true,
  cancelable: false,
  composed: false,
});

const layoutMarginEls = () => {
  // Find any conflicting margin elements and add margins to the
  // top to prevent overlap
  const marginChildren = window.document.querySelectorAll(
    ".column-margin.column-container > *, .margin-caption, .aside"
  );

  let lastBottom = 0;
  for (const marginChild of marginChildren) {
    if (marginChild.offsetParent !== null) {
      // clear the top margin so we recompute it
      marginChild.style.marginTop = null;
      const top = marginChild.getBoundingClientRect().top + window.scrollY;
      if (top < lastBottom) {
        const marginChildStyle = window.getComputedStyle(marginChild);
        const marginBottom = parseFloat(marginChildStyle["marginBottom"]);
        const margin = lastBottom - top + marginBottom;
        marginChild.style.marginTop = `${margin}px`;
      }
      const styles = window.getComputedStyle(marginChild);
      const marginTop = parseFloat(styles["marginTop"]);
      lastBottom = top + marginChild.getBoundingClientRect().height + marginTop;
    }
  }
};

// Below the md breakpoint the sidebar table of contents is hidden. Offer a
// pill that opens a copy of it in a modal bottom sheet instead.
const setupMobileToc = (tocEl) => {
  const list = tocEl?.querySelector(":scope > ul");
  if (
    !list ||
    tocEl.closest("main") ||
    window.document.getElementById("TOC-body") ||
    typeof HTMLDialogElement === "undefined" ||
    typeof HTMLDialogElement.prototype.showModal !== "function" ||
    list.querySelectorAll("a").length < 2
  ) {
    return;
  }

  const root = window.document.documentElement;
  const label =
    tocEl.querySelector("#toc-title")?.textContent.trim() ||
    "Table of contents";
  const closeLabel =
    tocEl.getAttribute("data-toc-sheet-close-label") ||
    "Close table of contents";
  const breakpoint =
    parseFloat(
      window
        .getComputedStyle(root)
        .getPropertyValue("--bs-breakpoint-md")
    ) || 768;
  const narrow = window.matchMedia(`(max-width: ${breakpoint - 0.02}px)`);
  const kHeading = ":is(h1, h2, h3, h4, h5, h6)";

  const build = () => {
    const sheet = window.document.createElement("dialog");
    sheet.id = "quarto-toc-sheet";
    sheet.className = "quarto-toc-sheet";
    sheet.setAttribute("aria-labelledby", "quarto-toc-sheet-title");

    const header = window.document.createElement("div");
    header.className = "quarto-toc-sheet-header";
    const title = window.document.createElement("span");
    title.id = "quarto-toc-sheet-title";
    title.className = "quarto-toc-sheet-title";
    title.textContent = label;
    const close = window.document.createElement("button");
    close.type = "button";
    close.className = "quarto-toc-sheet-close";
    close.setAttribute("aria-label", closeLabel);
    close.innerHTML = '<i class="bi bi-x-lg" aria-hidden="true"></i>';
    header.append(title, close);

    const nav = window.document.createElement("nav");
    nav.setAttribute("aria-labelledby", "quarto-toc-sheet-title");
    sheet.append(header, nav);

    const pill = window.document.createElement("button");
    pill.type = "button";
    pill.className = "quarto-toc-pill";
    pill.setAttribute("aria-haspopup", "dialog");
    pill.setAttribute("aria-expanded", "false");
    pill.setAttribute("aria-controls", sheet.id);
    pill.innerHTML = '<i class="bi bi-list-nested" aria-hidden="true"></i>';
    const pillLabel = window.document.createElement("span");
    pillLabel.className = "quarto-toc-pill-label";
    pillLabel.textContent = label;
    pill.append(pillLabel);

    // The copy keeps the links and scroll targets of the original, but
    // none of its ids, which must stay unique. It lists every entry: the
    // page cannot scroll while the sheet is open, so branches that the
    // sidebar collapses would stay out of reach.
    let copy = null;
    const markCurrent = () => {
      copy
        .querySelectorAll("ul.collapse, ul.collapsing")
        .forEach((ul) => ul.classList.remove("collapse", "collapsing"));
      copy
        .querySelectorAll("a[aria-current]")
        .forEach((a) => a.removeAttribute("aria-current"));
      const active = copy.querySelectorAll("a.active");
      active[active.length - 1]?.setAttribute("aria-current", "location");
    };
    const mount = () => {
      const fresh = list.cloneNode(true);
      [fresh, ...fresh.querySelectorAll("[id]")].forEach((el) =>
        el.removeAttribute("id")
      );
      const focusedHref = copy?.contains(window.document.activeElement)
        ? window.document.activeElement.getAttribute("href")
        : null;
      if (copy) {
        copy.replaceWith(fresh);
      } else {
        nav.append(fresh);
      }
      copy = fresh;
      markCurrent();
      if (focusedHref) {
        [...copy.querySelectorAll("a")]
          .find((a) => a.getAttribute("href") === focusedHref)
          ?.focus();
      }
    };
    // Scripts may also hide entries after load with the hidden attribute.
    const kMirrored = ["class", "hidden"];
    const mirrorState = () => {
      const source = list.querySelectorAll("ul, li, a");
      const target = copy.querySelectorAll("ul, li, a");
      source.forEach((el, index) => {
        for (const name of kMirrored) {
          const value = el.getAttribute(name);
          if (target[index].getAttribute(name) === value) {
            continue;
          }
          if (value === null) {
            target[index].removeAttribute(name);
          } else {
            target[index].setAttribute(name, value);
          }
        }
      });
      markCurrent();
    };
    mount();

    // Other scripts may add nodes inside the TOC links, so a copy paired by
    // position can drift. Clone again on any child change and copy only the
    // classes and hidden otherwise, at most once for each animation frame.
    let frame = 0;
    let reclone = false;
    const observer = new MutationObserver((records) => {
      if (records.some((record) => record.type === "childList")) {
        reclone = true;
      }
      if (frame) {
        return;
      }
      frame = requestAnimationFrame(() => {
        frame = 0;
        if (reclone) {
          mount();
        } else {
          mirrorState();
        }
        reclone = false;
      });
    });
    observer.observe(list, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: kMirrored,
    });

    const unlockScroll = () => {
      root.classList.remove("quarto-toc-sheet-open");
    };
    const open = () => {
      sheet.showModal();
      root.classList.add("quarto-toc-sheet-open");
      pill.setAttribute("aria-expanded", "true");
      (
        copy.querySelector("a[aria-current]") || copy.querySelector("a")
      )?.focus();
    };
    const dismiss = () => {
      unlockScroll();
      sheet.close();
    };
    pill.addEventListener("click", open);
    close.addEventListener("click", dismiss);
    sheet.addEventListener("close", () => {
      unlockScroll();
      pill.setAttribute("aria-expanded", "false");
      // A click on the backdrop can leave the focus on the body in WebKit.
      const active = window.document.activeElement;
      if (active === window.document.body || sheet.contains(active)) {
        pill.focus();
      }
    });
    let pendingHash = null;
    sheet.addEventListener("click", (event) => {
      const link = event.target.closest("a");
      if (!link) {
        const box = sheet.getBoundingClientRect();
        if (
          event.clientX < box.left ||
          event.clientX > box.right ||
          event.clientY < box.top ||
          event.clientY > box.bottom
        ) {
          dismiss();
        }
        return;
      }
      dismiss();
      const plain =
        !event.defaultPrevented &&
        !(event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) &&
        link.origin + link.pathname ===
          window.location.origin + window.location.pathname;
      if (!plain) {
        return;
      }
      // Like the browser, look the id up as written first, then decoded: an
      // id may hold a "%" that does not start a valid escape (#15297).
      const rawId = link.hash.slice(1);
      let decodedId = rawId;
      try {
        decodedId = decodeURIComponent(rawId);
      } catch {
        // Keep the raw id.
      }
      // Move focus to the target after the browser follows the link, so that
      // keyboard and screen reader users land on the section.
      const focusTarget = () => {
        const target =
          window.document.getElementById(rawId) ||
          window.document.getElementById(decodedId);
        const active = window.document.activeElement;
        if (!target || (active !== window.document.body && active !== pill)) {
          return;
        }
        const heading = target.matches(kHeading)
          ? target
          : target.querySelector(`:scope > ${kHeading}`) || target;
        if (!heading.hasAttribute("tabindex")) {
          heading.setAttribute("tabindex", "-1");
          heading.addEventListener(
            "blur",
            () => heading.removeAttribute("tabindex"),
            { once: true }
          );
        }
        heading.focus({ preventScroll: true });
      };
      // Some browsers follow the link after a frame, and a fragment
      // navigation clears the focus, so wait for it when the hash changes.
      pendingHash?.abort();
      if (link.hash === window.location.hash) {
        requestAnimationFrame(focusTarget);
        return;
      }
      // Another script can cancel the navigation, so stop waiting at the next
      // sheet link, at a hash change to another target, or after a second.
      const pending = new AbortController();
      pendingHash = pending;
      window.addEventListener(
        "hashchange",
        () => {
          pending.abort();
          if (window.location.hash === link.hash) {
            setTimeout(focusTarget, 0);
          }
        },
        { signal: pending.signal }
      );
      setTimeout(() => pending.abort(), 1000);
    });

    const main =
      window.document.querySelector("#quarto-content > main") ||
      window.document.querySelector("main");
    if (main) {
      main.before(pill, sheet);
    } else {
      window.document.body.append(pill, sheet);
    }

    // The stylesheet keeps focused elements and the end of the page clear of
    // the pill, from its height, and the end of the page clear of
    // back-to-top. quarto-nav.js hides back-to-top until the reader scrolls
    // up, so keep the last height it had on screen.
    const backToTop = window.document.getElementById("quarto-back-to-top");
    const heightObserver = new ResizeObserver((entries) => {
      for (const { target } of entries) {
        const height = target.getBoundingClientRect().height;
        if (target === pill) {
          root.style.setProperty("--quarto-toc-pill-height", `${height}px`);
        } else if (height > 0) {
          root.style.setProperty(
            "--quarto-toc-back-to-top-height",
            `${height}px`
          );
        }
      }
    });
    heightObserver.observe(pill);
    if (backToTop) {
      heightObserver.observe(backToTop);
    }

    // Content wider than the screen widens the layout viewport on a phone, and
    // a fixed element follows its far edge off screen. Offset the pill, the
    // sheet and back-to-top by the gap to the visual viewport. A hidden fixed
    // box measures the area that fixed elements use, which leaves out a
    // classic desktop scrollbar.
    const viewport = window.visualViewport;
    const listeners = new AbortController();
    let placeFrame = 0;
    let area = null;
    if (viewport) {
      const { signal } = listeners;
      area = window.document.createElement("div");
      area.setAttribute("aria-hidden", "true");
      area.style.cssText =
        "display: block; position: fixed; inset: 0; margin: 0; padding: 0; border: 0; " +
        "width: auto; height: auto; min-width: 0; min-height: 0; max-width: none; max-height: none; " +
        "visibility: hidden; pointer-events: none;";
      window.document.body.append(area);
      const apply = () => {
        placeFrame = 0;
        const box = area.getBoundingClientRect();
        const offsetX = box.right - (viewport.offsetLeft + viewport.width);
        const offsetY = box.bottom - (viewport.offsetTop + viewport.height);
        const offsetLeft = viewport.offsetLeft - box.left;
        root.style.setProperty(
          "--quarto-toc-offset-x",
          `${Math.max(0, offsetX)}px`
        );
        root.style.setProperty(
          "--quarto-toc-offset-y",
          `${Math.max(0, offsetY)}px`
        );
        root.style.setProperty(
          "--quarto-toc-offset-left",
          `${Math.max(0, offsetLeft)}px`
        );
      };
      const place = () => {
        if (!placeFrame) {
          placeFrame = requestAnimationFrame(apply);
        }
      };
      viewport.addEventListener("resize", place, { signal });
      viewport.addEventListener("scroll", place, { signal });
      window.addEventListener("resize", place, { signal });
      window.addEventListener("scroll", place, { signal, passive: true });
      window.addEventListener("load", place, { signal });
      apply();
    }

    // When the screen widens, the side TOC shows again and the pill goes away.
    // Move focus that was on the pill or in the sheet to the current link
    // there, so that it does not drop to the body.
    const handOverFocus = () => {
      const active = list.querySelectorAll("a.active");
      for (const link of [active[active.length - 1], list.querySelector("a")]) {
        link?.focus();
        if (window.document.activeElement === link) {
          return;
        }
      }
    };

    return () => {
      const focused = window.document.activeElement;
      const hadFocus = focused === pill || sheet.contains(focused);
      listeners.abort();
      pendingHash?.abort();
      heightObserver.disconnect();
      cancelAnimationFrame(placeFrame);
      area?.remove();
      [
        "pill-height",
        "back-to-top-height",
        "offset-x",
        "offset-y",
        "offset-left",
      ].forEach((name) => root.style.removeProperty(`--quarto-toc-${name}`));
      observer.disconnect();
      cancelAnimationFrame(frame);
      unlockScroll();
      if (sheet.open) {
        sheet.close();
      }
      pill.remove();
      sheet.remove();
      if (hadFocus) {
        handOverFocus();
      }
    };
  };

  let teardown = null;
  const sync = () => {
    if (narrow.matches && !teardown) {
      teardown = build();
    } else if (!narrow.matches && teardown) {
      teardown();
      teardown = null;
    }
  };
  sync();
  narrow.addEventListener("change", sync);
};

window.document.addEventListener("DOMContentLoaded", function (_event) {
  // Recompute the position of margin elements and re-sync scrollable regions
  // anytime the body size changes. Trailing, so a resize that ends inside the
  // wait is still handled rather than left at a size the page no longer has.
  if (window.ResizeObserver) {
    const resizeObserver = new window.ResizeObserver(
      throttle(() => {
        layoutMarginEls();
        scrollableRegions.syncScrollableRegions();
        if (
          window.document.body.getBoundingClientRect().width < 990 &&
          isReaderMode()
        ) {
          quartoToggleReader();
        }
      }, 50, true)
    );
    resizeObserver.observe(window.document.body);
  }
  scrollableRegions.syncScrollableRegions();

  const tocEl = window.document.querySelector('nav.toc-active[role="doc-toc"]');
  setupMobileToc(tocEl);
  const sidebarEl = window.document.getElementById("quarto-sidebar");
  const leftTocEl = window.document.getElementById("quarto-sidebar-toc-left");
  const marginSidebarEl = window.document.getElementById(
    "quarto-margin-sidebar"
  );
  // function to determine whether the element has a previous sibling that is active
  const prevSiblingIsActiveLink = (el) => {
    const sibling = el.previousElementSibling;
    if (sibling && sibling.tagName === "A") {
      return sibling.classList.contains("active");
    } else {
      return false;
    }
  };

  // dispatch for htmlwidgets
  // they use slideenter event to trigger resize
  function fireSlideEnter() {
    const event = window.document.createEvent("Event");
    event.initEvent("slideenter", true, true);
    window.document.dispatchEvent(event);
  }

  const tabs = window.document.querySelectorAll('a[data-bs-toggle="tab"]');
  tabs.forEach((tab) => {
    tab.addEventListener("shown.bs.tab", fireSlideEnter);
  });

  // dispatch for shiny
  // they use BS shown and hidden events to trigger rendering
  function distpatchShinyEvents(previous, current) {
    if (window.jQuery) {
      if (previous) {
        window.jQuery(previous).trigger("hidden");
      }
      if (current) {
        window.jQuery(current).trigger("shown");
      }
    }
  }

  // tabby.js listener: Trigger event for htmlwidget and shiny
  document.addEventListener(
    "tabby",
    function (event) {
      fireSlideEnter();
      distpatchShinyEvents(event.detail.previousTab, event.detail.tab);
    },
    false
  );

  // Track scrolling and mark TOC links as active
  // get table of contents and sidebar (bail if we don't have at least one)
  const tocLinks = tocEl
    ? [...tocEl.querySelectorAll("a[data-scroll-target]")]
    : [];
  // The active class marks the entry for the section in view for sighted
  // readers only; aria-current gives screen readers the same information.
  const makeActive = (link) => {
    tocLinks[link].classList.add("active");
    tocLinks[link].setAttribute("aria-current", "location");
  };
  const removeActive = (link) => {
    tocLinks[link].classList.remove("active");
    tocLinks[link].removeAttribute("aria-current");
  };
  const removeAllActive = () =>
    [...Array(tocLinks.length).keys()].forEach((link) => removeActive(link));

  // activate the anchor for a section associated with this TOC entry
  tocLinks.forEach((link) => {
    link.addEventListener("click", () => {
      if (link.href.indexOf("#") !== -1) {
        const anchor = link.href.split("#")[1];
        const heading = window.document.querySelector(
          `[data-anchor-id="${anchor}"]`
        );
        if (heading) {
          // Add the class
          heading.classList.add("reveal-anchorjs-link");

          // function to show the anchor
          const handleMouseout = () => {
            heading.classList.remove("reveal-anchorjs-link");
            heading.removeEventListener("mouseout", handleMouseout);
          };

          // add a function to clear the anchor when the user mouses out of it
          heading.addEventListener("mouseout", handleMouseout);
        }
      }
    });
  });

  // An id may contain a "%" that does not start a valid escape (#15297), so
  // decoding must not throw: that would stop the rest of this handler.
  const safeDecodeURI = (value) => {
    try {
      return decodeURI(value);
    } catch {
      return value;
    }
  };

  // data-scroll-target holds the link's raw href with ":" escaped as "\:".
  // Like the browser does for a URL fragment, look the id up as written first,
  // then percent-decoded.
  const sections = tocLinks.map((link) => {
    const target = link.getAttribute("data-scroll-target");
    if (target.startsWith("#")) {
      const id = target.slice(1).replace(/\\:/g, ":");
      return (
        window.document.getElementById(id) ||
        window.document.getElementById(safeDecodeURI(id))
      );
    } else {
      try {
        return window.document.querySelector(safeDecodeURI(target));
      } catch {
        return null;
      }
    }
  });

  const sectionMargin = 200;
  let currentActive = 0;
  // track whether we've initialized state the first time
  let init = false;

  const updateActiveLink = () => {
    // The index from bottom to top (e.g. reversed list)
    let sectionIndex = -1;
    if (
      window.innerHeight + window.pageYOffset >=
      window.document.body.offsetHeight
    ) {
      // This is the no-scroll case where last section should be the active one
      sectionIndex = 0;
    } else {
      // This finds the last section visible on screen that should be made active
      sectionIndex = [...sections].reverse().findIndex((section) => {
        if (section) {
          return window.pageYOffset >= section.offsetTop - sectionMargin;
        } else {
          return false;
        }
      });
    }
    if (sectionIndex > -1) {
      const current = sections.length - sectionIndex - 1;
      if (current !== currentActive) {
        removeAllActive();
        currentActive = current;
        makeActive(current);
        if (init) {
          window.dispatchEvent(sectionChanged);
        }
        init = true;
      }
    }
  };

  const inHiddenRegion = (top, bottom, hiddenRegions) => {
    for (const region of hiddenRegions) {
      if (top <= region.bottom && bottom >= region.top) {
        return true;
      }
    }
    return false;
  };

  const categorySelector = "header.quarto-title-block .quarto-category";
  const activateCategories = (href) => {
    // Find any categories
    // Surround them with a link pointing back to:
    // #category=Authoring
    try {
      const categoryEls = window.document.querySelectorAll(categorySelector);
      for (const categoryEl of categoryEls) {
        const categoryText = categoryEl.textContent;
        if (categoryText) {
          const link = `${href}#category=${encodeURIComponent(categoryText)}`;
          const linkEl = window.document.createElement("a");
          linkEl.setAttribute("href", link);
          for (const child of categoryEl.childNodes) {
            linkEl.append(child);
          }
          categoryEl.appendChild(linkEl);
        }
      }
    } catch {
      // Ignore errors
    }
  };
  function hasTitleCategories() {
    return window.document.querySelector(categorySelector) !== null;
  }

  // The directory part of a path, with its trailing slash.
  function directoryOf(path) {
    return path.replace(/[^/]+$/, "");
  }

  function offsetRelativeUrl(url) {
    const offset = getMeta("quarto:offset");
    return offset ? offset + url : url;
  }

  function offsetAbsoluteUrl(url) {
    const offset = getMeta("quarto:offset");
    const baseUrl = new URL(offset, window.location);

    const projRelativeUrl = url.replace(baseUrl, "");
    if (projRelativeUrl.startsWith("/")) {
      return projRelativeUrl;
    } else {
      return "/" + projRelativeUrl;
    }
  }

  // read a meta tag value
  function getMeta(metaName) {
    const metas = window.document.getElementsByTagName("meta");
    for (let i = 0; i < metas.length; i++) {
      if (metas[i].getAttribute("name") === metaName) {
        return metas[i].getAttribute("content");
      }
    }
    return "";
  }

  async function findAndActivateCategories() {
    // Categories search with listing only use path without query
    const currentPagePath = offsetAbsoluteUrl(
      window.location.origin + window.location.pathname
    );
    const response = await fetch(offsetRelativeUrl("listings.json"));
    if (response.status == 200) {
      return response.json().then(function (listingPaths) {
        const listingHrefs = [];
        for (const listingPath of listingPaths) {
          const pathWithoutLeadingSlash = listingPath.listing.substring(1);
          for (const item of listingPath.items) {
            const encodedItem = encodeURI(item);
            if (
              encodedItem === currentPagePath ||
              encodedItem === currentPagePath + "index.html"
            ) {
              // Resolve this path against the offset to be sure
              // we already are using the correct path to the listing
              // (this adjusts the listing urls to be rooted against
              // whatever root the page is actually running against)
              const relative = offsetRelativeUrl(pathWithoutLeadingSlash);
              const baseUrl = window.location;
              const resolvedPath = new URL(relative, baseUrl);
              listingHrefs.push(resolvedPath.pathname);
              break;
            }
          }
        }

        // Look up the tree for a nearby linting and use that if we find one
        const nearestListing = findNearestParentListing(
          offsetAbsoluteUrl(window.location.pathname),
          listingHrefs
        );

        // See if the referrer is a listing page for this item. listingHrefs
        // are full pathnames, so compare against the referrer's pathname.
        const referrer = document.referrer
          ? new URL(document.referrer)
          : undefined;
        const referrerListing =
          referrer?.origin === window.location.origin
            ? listingHrefs.find(
                (listingHref) =>
                  listingHref === referrer.pathname ||
                  listingHref === referrer.pathname + "index.html"
              )
            : undefined;

        // The listing the reader came from wins when the nearest listing is
        // no more specific: the site root listing, which is an ancestor of
        // every page, or another listing in the referrer's own directory.
        const nearestDir = nearestListing && directoryOf(nearestListing);
        const siteRootDir = directoryOf(
          new URL(offsetRelativeUrl(""), window.location).pathname
        );
        const preferReferrer =
          referrerListing &&
          (nearestDir === siteRootDir ||
            nearestDir === directoryOf(referrerListing));

        if (nearestListing && !preferReferrer) {
          activateCategories(nearestListing);
        } else if (referrerListing) {
          activateCategories(referrerListing);
        } else if (listingHrefs.length > 0) {
          // Otherwise, just fall back to the first listing
          activateCategories(listingHrefs[0]);
        }
      });
    }
  }
  if (hasTitleCategories()) {
    findAndActivateCategories();
  }

  const findNearestParentListing = (href, listingHrefs) => {
    if (!href || !listingHrefs?.length) {
      return undefined;
    }
    // Match listings whose directory is a prefix of the post directory at a
    // path-segment boundary, then keep the deepest one.
    const postDir = directoryOf(href);
    let best;
    let bestLen = -1;
    for (const listingHref of listingHrefs) {
      const listingDir = directoryOf(listingHref);
      if (postDir.startsWith(listingDir) && listingDir.length > bestLen) {
        best = listingHref;
        bestLen = listingDir.length;
      }
    }
    return best;
  };

  // Shows `el` (a sidebar or a TOC) as a collapsed menu while content
  // overlaps it, or in reader mode. The menu holds `el`'s own children while
  // it is shown, so everything that updates them keeps working.
  const manageSidebarVisiblity = (el, placeholderDescriptor) => {
    let isVisible = true;
    let elRect;
    let menu;

    // The hamburger button and the sidebar backdrop toggle every element with
    // quarto-sidebar-collapse-item, so the menu panel must not carry it.
    const kPanelClassDenylist = [
      "collapse",
      "collapse-horizontal",
      "show",
      "quarto-sidebar-collapse-item",
    ];

    // Keep the spacer as tall as the moved content, measured the way the
    // overlap check measured `el`'s last child before the move.
    const sizeSpacer = () => {
      if (!menu) {
        return;
      }
      const first = menu.panel.firstElementChild;
      const last = menu.panel.lastElementChild;
      if (!first) {
        return;
      }
      const height = Math.round(
        last.getBoundingClientRect().bottom -
          first.getBoundingClientRect().top +
          parseFloat(window.getComputedStyle(first).marginTop)
      );
      if (height !== menu.spacerHeight) {
        menu.spacer.style.height = `${height}px`;
        menu.spacerHeight = height;
      }
    };

    // Closes search results that belong to a search box inside `panel`; they
    // render in a top-level container, outside the menu.
    const closeSearchIn = (panel) => {
      if (panel.querySelector(".aa-Form") && window.quartoCloseSearch) {
        window.quartoCloseSearch();
      }
    };

    // Focuses the first candidate that can take focus now: `focus()` is a
    // no-op on hidden or disabled elements. Below the breakpoints `el` is
    // hidden, so fall back to the hamburger button (websites), then to the
    // skip link's target, the main content, which has tabindex="-1".
    const kFocusableSelector =
      'a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])';
    const restoreFocus = (node) => {
      const skipLink = window.document.getElementById("quarto-skip-link");
      const candidates = [
        node,
        ...el.querySelectorAll(kFocusableSelector),
        window.document.querySelector(".quarto-btn-toggle"),
        skipLink
          ? window.document.getElementById(skipLink.hash.slice(1))
          : null,
      ];
      for (const candidate of candidates) {
        if (!candidate) {
          continue;
        }
        candidate.focus({ preventScroll: true });
        if (window.document.activeElement === candidate) {
          return;
        }
      }
    };

    const setMenuOpen = (open) => {
      if (!menu || menu.open === open) {
        return;
      }
      const focusInPanel = menu.panel.contains(window.document.activeElement);
      menu.open = open;
      menu.title.setAttribute("aria-expanded", String(open));
      menu.container.classList.toggle("expanded", open);
      menu.panel.inert = !open;
      menu.panel.style.height = open ? null : "0px";
      if (!open) {
        if (focusInPanel) {
          menu.title.focus({ preventScroll: true });
        }
        closeSearchIn(menu.panel);
      }
    };

    const convertToMenu = () => {
      if (menu) {
        return;
      }
      const hadFocus = el.contains(window.document.activeElement);

      const container = window.document.createElement("div");
      container.id = placeholderDescriptor.id;
      container.classList.add(
        "zindex-over-content",
        "quarto-sidebar-toggle",
        "headroom-target" // Marks this to be managed by headroom
      );
      container.style.width = "100%";
      container.style.position = "fixed";
      // Top left of `el`, same width as `el`
      const position = () => {
        if (!elRect) {
          elRect = el.getBoundingClientRect();
        }
        container.style.left = `${elRect.left}px`;
        container.style.top = `${elRect.top}px`;
        container.style.width = `${elRect.width}px`;
      };
      elRect = undefined;
      position(); // measures `el` before its children move

      const title = window.document.createElement("button");
      title.type = "button";
      title.classList.add("zindex-over-content", "quarto-sidebar-toggle-title");
      title.setAttribute("aria-expanded", "false");
      title.setAttribute(
        "aria-controls",
        `${placeholderDescriptor.id}-contents`
      );
      const titleEl = window.document.body.querySelector(
        placeholderDescriptor.titleSelector
      );
      // No title (an untitled page, or a margin holding only other or code
      // links): show `el`'s name, or its first heading, so the toggle is
      // visible and named.
      const titleText =
        (titleEl && (titleEl.textContent || titleEl.innerText)) ||
        el.getAttribute("aria-label") ||
        el.querySelector("h2, h3")?.textContent.trim();
      if (titleText) {
        const icon = window.document.createElement("i");
        icon.classList.add("quarto-sidebar-toggle-icon", "bi", "bi-caret-down-fill");
        icon.setAttribute("aria-hidden", "true");
        title.append(titleText, icon);
      }

      // The website sidebar is a named nav: the panel takes over its name
      // while `el` is empty.
      const isNav = el.tagName === "NAV";
      const panel = window.document.createElement(isNav ? "nav" : "div");
      panel.id = `${placeholderDescriptor.id}-contents`;
      panel.classList.add(
        ...[...el.classList].filter((cls) => !kPanelClassDenylist.includes(cls)),
        "zindex-over-content",
        "quarto-sidebar-toggle-contents"
      );
      if (isNav && el.hasAttribute("aria-label")) {
        panel.setAttribute("aria-label", el.getAttribute("aria-label"));
      }
      panel.inert = true;
      panel.style.height = "0px";
      panel.addEventListener("quarto-search-reveal", () => setMenuOpen(true));

      // A #toc-title directly in `el` stays there, so its id stays unique.
      const moved = [...el.children].filter((child) => child.id !== "toc-title");
      panel.append(...moved);

      // The overlap check measures `el`'s last child: this spacer stands in
      // for the moved content.
      const spacer = window.document.createElement("div");
      spacer.setAttribute("aria-hidden", "true");
      spacer.style.flexShrink = "0";
      el.append(spacer);
      if (isNav) {
        el.setAttribute("aria-hidden", "true");
      }

      container.append(title, panel);
      el.parentElement.prepend(container);

      title.addEventListener("click", () => setMenuOpen(!menu.open));
      // The sidebar navigation opens and closes sections inside the menu, so
      // only links close it, and only for the TOCs.
      if (placeholderDescriptor.dismissOnClick) {
        panel.addEventListener("click", (event) => {
          if (event.target.closest("a")) {
            setMenuOpen(false);
          }
        });
      }

      const onScroll = throttle(() => setMenuOpen(false), 50);
      const onResize = throttle(() => {
        elRect = undefined;
        position();
      }, 50);
      const onHrChanged = () => {
        elRect = undefined;
      };
      window.document.addEventListener("scroll", onScroll);
      window.addEventListener("resize", onResize);
      window.addEventListener("quarto-hrChanged", onHrChanged);

      menu = {
        container,
        title,
        panel,
        spacer,
        moved,
        hidEl: isNav,
        spacerHeight: undefined,
        open: false,
        onScroll,
        onResize,
        onHrChanged,
      };
      sizeSpacer();
      if (hadFocus) {
        title.focus({ preventScroll: true });
      }
    };

    const convertToSidebar = () => {
      if (!menu) {
        return;
      }
      const focused = window.document.activeElement;
      const focusInPanel = menu.panel.contains(focused);
      const focusOnTitle = focused === menu.title;
      if (menu.open) {
        closeSearchIn(menu.panel);
      }
      window.document.removeEventListener("scroll", menu.onScroll);
      window.removeEventListener("resize", menu.onResize);
      window.removeEventListener("quarto-hrChanged", menu.onHrChanged);
      menu.spacer.remove();
      if (menu.hidEl) {
        el.removeAttribute("aria-hidden");
      }
      el.append(...menu.moved);
      menu.container.remove();
      menu = undefined;
      if (focusInPanel) {
        restoreFocus(focused);
      } else if (focusOnTitle) {
        restoreFocus(undefined);
      }
    };

    return (hiddenRegions) => {
      if (el === null) {
        return;
      }

      // Below this width the hamburger (sidebar) or the stacked layout (TOC)
      // owns these elements, so never show them as a menu there.
      if (window.matchMedia(placeholderDescriptor.narrowQuery).matches) {
        convertToSidebar();
        isVisible = true;
        return;
      }

      sizeSpacer();
      const lastChildEl = el.lastElementChild;
      if (!lastChildEl) {
        return;
      }

      if (isReaderMode()) {
        convertToMenu();
        isVisible = false;
      } else {
        // Find the top and bottom of the element that is being managed
        const elTop = el.offsetTop;
        const elBottom =
          elTop + lastChildEl.offsetTop + lastChildEl.offsetHeight;

        if (!isVisible) {
          // If the element is currently not visible reveal it if there are
          // no conflicts with overlay regions
          if (!inHiddenRegion(elTop, elBottom, hiddenRegions)) {
            convertToSidebar();
            isVisible = true;
          }
        } else {
          // If the element is visible, hide it if it conflicts with overlay
          // regions and show it as a menu instead
          if (inHiddenRegion(elTop, elBottom, hiddenRegions)) {
            convertToMenu();
            isVisible = false;
          }
        }
      }
    };
  };

  const tabEls = document.querySelectorAll('a[data-bs-toggle="tab"]');
  for (const tabEl of tabEls) {
    const id = tabEl.getAttribute("data-bs-target");
    if (id) {
      const columnEl = document.querySelector(
        `${id} .column-margin, .tabset-margin-content`
      );
      if (columnEl)
        tabEl.addEventListener("shown.bs.tab", function (event) {
          const el = event.srcElement;
          if (el) {
            const visibleCls = `${el.id}-margin-content`;
            // walk up until we find a parent tabset
            let panelTabsetEl = el.parentElement;
            while (panelTabsetEl) {
              if (panelTabsetEl.classList.contains("panel-tabset")) {
                break;
              }
              panelTabsetEl = panelTabsetEl.parentElement;
            }

            if (panelTabsetEl) {
              const prevSib = panelTabsetEl.previousElementSibling;
              if (
                prevSib &&
                prevSib.classList.contains("tabset-margin-container")
              ) {
                const childNodes = prevSib.querySelectorAll(
                  ".tabset-margin-content"
                );
                for (const childEl of childNodes) {
                  if (childEl.classList.contains(visibleCls)) {
                    childEl.classList.remove("collapse");
                  } else {
                    childEl.classList.add("collapse");
                  }
                }
              }
            }
          }

          layoutMarginEls();
        });
    }
  }

  // Manage the visibility of the toc and the sidebar
  const marginScrollVisibility = manageSidebarVisiblity(marginSidebarEl, {
    id: "quarto-toc-toggle",
    titleSelector: "#toc-title",
    dismissOnClick: true,
    narrowQuery: "(max-width: 767.98px)",
  });
  const sidebarScrollVisiblity = manageSidebarVisiblity(sidebarEl, {
    id: "quarto-sidebarnav-toggle",
    titleSelector: ".title",
    dismissOnClick: false,
    narrowQuery: "(max-width: 991.98px)",
  });
  let tocLeftScrollVisibility;
  if (leftTocEl) {
    tocLeftScrollVisibility = manageSidebarVisiblity(leftTocEl, {
      id: "quarto-lefttoc-toggle",
      titleSelector: "#toc-title",
      dismissOnClick: true,
      narrowQuery: "(max-width: 767.98px)",
    });
  }

  // Find the first element that uses formatting in special columns
  const conflictingEls = window.document.body.querySelectorAll(
    '[class^="column-"], [class*=" column-"], aside, [class*="margin-caption"], [class*=" margin-caption"], [class*="margin-ref"], [class*=" margin-ref"]'
  );

  // Filter all the possibly conflicting elements into ones
  // the do conflict on the left or ride side
  const arrConflictingEls = Array.from(conflictingEls);
  const leftSideConflictEls = arrConflictingEls.filter((el) => {
    if (el.tagName === "ASIDE") {
      return false;
    }
    return Array.from(el.classList).find((className) => {
      return (
        className !== "column-body" &&
        className.startsWith("column-") &&
        !className.endsWith("right") &&
        !className.endsWith("container") &&
        className !== "column-margin"
      );
    });
  });
  const rightSideConflictEls = arrConflictingEls.filter((el) => {
    if (el.tagName === "ASIDE") {
      return true;
    }

    const hasMarginCaption = Array.from(el.classList).find((className) => {
      return className == "margin-caption";
    });
    if (hasMarginCaption) {
      return true;
    }

    return Array.from(el.classList).find((className) => {
      return (
        className !== "column-body" &&
        !className.endsWith("container") &&
        className.startsWith("column-") &&
        !className.endsWith("left")
      );
    });
  });

  const kOverlapPaddingSize = 10;
  function toRegions(els) {
    return els.map((el) => {
      const boundRect = el.getBoundingClientRect();
      const top =
        boundRect.top +
        document.documentElement.scrollTop -
        kOverlapPaddingSize;
      return {
        top,
        bottom: top + el.scrollHeight + 2 * kOverlapPaddingSize,
      };
    });
  }

  let hasObserved = false;
  const visibleItemObserver = (els) => {
    let visibleElements = [...els];
    const intersectionObserver = new IntersectionObserver(
      (entries, _observer) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            if (visibleElements.indexOf(entry.target) === -1) {
              visibleElements.push(entry.target);
            }
          } else {
            visibleElements = visibleElements.filter((visibleEntry) => {
              return visibleEntry !== entry;
            });
          }
        });

        if (!hasObserved) {
          hideOverlappedSidebars();
        }
        hasObserved = true;
      },
      {}
    );
    els.forEach((el) => {
      intersectionObserver.observe(el);
    });

    return {
      getVisibleEntries: () => {
        return visibleElements;
      },
    };
  };

  const rightElementObserver = visibleItemObserver(rightSideConflictEls);
  const leftElementObserver = visibleItemObserver(leftSideConflictEls);

  const hideOverlappedSidebars = () => {
    marginScrollVisibility(toRegions(rightElementObserver.getVisibleEntries()));
    sidebarScrollVisiblity(toRegions(leftElementObserver.getVisibleEntries()));
    if (tocLeftScrollVisibility) {
      tocLeftScrollVisibility(
        toRegions(leftElementObserver.getVisibleEntries())
      );
    }
  };

  // Re-check the menus when the layout crosses a breakpoint, also in reader
  // mode, where the resize handler below skips the check.
  for (const query of ["(max-width: 991.98px)", "(max-width: 767.98px)"]) {
    window.matchMedia(query).addEventListener("change", hideOverlappedSidebars);
  }

  window.quartoToggleReader = () => {
    // Applies a slow class (or removes it)
    // to update the transition speed
    const slowTransition = (slow) => {
      const manageTransition = (id, slow) => {
        const el = document.getElementById(id);
        if (el) {
          if (slow) {
            el.classList.add("slow");
          } else {
            el.classList.remove("slow");
          }
        }
      };

      manageTransition("TOC", slow);
      manageTransition("quarto-sidebar", slow);
    };
    const readerMode = !isReaderMode();
    setReaderModeValue(readerMode);

    // If we're entering reader mode, slow the transition
    if (readerMode) {
      slowTransition(readerMode);
    }
    highlightReaderToggle(readerMode);
    hideOverlappedSidebars();

    // If we're exiting reader mode, restore the non-slow transition
    if (!readerMode) {
      slowTransition(!readerMode);
    }
  };

  const highlightReaderToggle = (readerMode) => {
    const els = document.querySelectorAll(".quarto-reader-toggle");
    if (els) {
      els.forEach((el) => {
        if (readerMode) {
          el.classList.add("reader");
        } else {
          el.classList.remove("reader");
        }
      });
    }
  };

  const setReaderModeValue = (val) => {
    if (window.location.protocol !== "file:") {
      try {
        window.localStorage.setItem("quarto-reader-mode", val);
      } catch (e) {
        // The browser blocks site storage: keep the choice for this page view.
        localReaderMode = val;
      }
    } else {
      localReaderMode = val;
    }
  };

  const isReaderMode = () => {
    if (window.location.protocol !== "file:") {
      try {
        return window.localStorage.getItem("quarto-reader-mode") === "true";
      } catch (e) {
        // The browser blocks site storage: use the in-memory value.
        return localReaderMode;
      }
    } else {
      return localReaderMode;
    }
  };
  let localReaderMode = null;

  const tocOpenDepthStr = tocEl?.getAttribute("data-toc-expanded");
  const tocOpenDepth = tocOpenDepthStr ? Number(tocOpenDepthStr) : 1;

  // Walk the TOC and collapse/expand nodes
  // Nodes are expanded if:
  // - they are top level
  // - they have children that are 'active' links
  // - they are directly below an link that is 'active'
  const walk = (el, depth) => {
    // Tick depth when we enter a UL
    if (el.tagName === "UL") {
      depth = depth + 1;
    }

    // It this is active link
    let isActiveNode = false;
    if (el.tagName === "A" && el.classList.contains("active")) {
      isActiveNode = true;
    }

    // See if there is an active child to this element
    let hasActiveChild = false;
    for (const child of el.children) {
      hasActiveChild = walk(child, depth) || hasActiveChild;
    }

    // Process the collapse state if this is an UL
    if (el.tagName === "UL") {
      if (tocOpenDepth === -1 && depth > 1) {
        // toc-expand: false
        el.classList.add("collapse");
      } else if (
        depth <= tocOpenDepth ||
        hasActiveChild ||
        prevSiblingIsActiveLink(el)
      ) {
        el.classList.remove("collapse");
      } else {
        el.classList.add("collapse");
      }

      // untick depth when we leave a UL
      depth = depth - 1;
    }
    return hasActiveChild || isActiveNode;
  };

  // walk the TOC and expand / collapse any items that should be shown
  if (tocEl) {
    updateActiveLink();
    walk(tocEl, 0);
  }

  // Throttle the scroll event and walk peridiocally
  window.document.addEventListener(
    "scroll",
    throttle(() => {
      if (tocEl) {
        updateActiveLink();
        walk(tocEl, 0);
      }
      if (!isReaderMode()) {
        hideOverlappedSidebars();
      }
    }, 5)
  );
  window.addEventListener(
    "resize",
    throttle(() => {
      if (tocEl) {
        updateActiveLink();
        walk(tocEl, 0);
      }
      if (!isReaderMode()) {
        hideOverlappedSidebars();
      }
    }, 10)
  );
  hideOverlappedSidebars();
  highlightReaderToggle(isReaderMode());
});

tabsets.init();

// With `trailing`, a call dropped during the wait runs once the wait ends, so
// the last event of a burst is never lost.
function throttle(func, wait, trailing = false) {
  let waiting = false;
  let pending = null;
  const release = function () {
    if (pending) {
      const [context, args] = pending;
      pending = null;
      func.apply(context, args);
      setTimeout(release, wait);
    } else {
      waiting = false;
    }
  };
  return function () {
    if (waiting) {
      if (trailing) {
        pending = [this, arguments];
      }
      return;
    }
    func.apply(this, arguments);
    waiting = true;
    setTimeout(release, wait);
  };
}
