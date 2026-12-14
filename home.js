const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const motionEase = 'cubic-bezier(.22, 1, .36, 1)';

// On Duo's cover screen, Safari paints overflowing backgrounds under its side controls.
// Keep all interactive content inside the layout viewport; extend only the photograph.
(() => {
  if (!/iPhone/.test(navigator.userAgent) || navigator.maxTouchPoints < 2) return;
  const root = document.documentElement;
  function measureSideControls() {
    const width = root.clientWidth;
    const gap = Math.round(screen.width - width);
    const enabled = matchMedia('(orientation: portrait)').matches
      && screen.width < 600 && width >= 320 && width <= 430 && gap >= 40 && gap <= 128;
    root.toggleAttribute('data-side-controls', enabled);
    root.style.setProperty('--side-controls-width', `${enabled ? gap : 0}px`);
    root.style.setProperty('--layout-viewport-width', `${width}px`);
    root.toggleAttribute('data-page-zoomed', enabled && (visualViewport?.scale || 1) > 1.01);
  }
  measureSideControls();
  window.addEventListener('resize', measureSideControls, { passive: true });
  window.addEventListener('pageshow', measureSideControls);
  window.visualViewport?.addEventListener('resize', measureSideControls, { passive: true });
})();

// Keep normal page scrolling; fold only the visual frame after leaving the hero.
const hero = document.querySelector('.hero');
const heroCopy = hero?.querySelector('.hero-copy');
const header = document.querySelector('.header');
const features = document.querySelector('#features');
const productLink = header?.querySelector('a[href="#features"]');

if (hero && heroCopy && header && features && productLink) {
  let collapsed = false;
  let foldY = 0;
  let featurePadding = 0;
  let scrollFrame = 0;

  function setFold(next) {
    if (next === collapsed) return;
    collapsed = next;
    hero.toggleAttribute('data-collapsed', next);
    heroCopy.inert = next;
    heroCopy.setAttribute('aria-hidden', String(next));
  }

  function syncFold() {
    scrollFrame = 0;
    const distance = window.scrollY - hero.offsetTop;
    const threshold = Math.min(200, hero.offsetHeight * .25);
    const hasCopyFocus = heroCopy.contains(document.activeElement);
    setFold(!reducedMotion.matches && !hasCopyFocus
      && distance > (collapsed ? threshold - 56 : threshold));
    const surface = collapsed || distance >= hero.offsetHeight - header.offsetHeight
      ? 'content' : 'hero';
    if (header.dataset.surface !== surface) header.dataset.surface = surface;
    const featureStart = hero.offsetTop + hero.offsetHeight - (collapsed ? foldY : 0)
      + featurePadding;
    const productActive = window.scrollY + header.offsetHeight + 48 >= featureStart;
    if (productActive) productLink.setAttribute('aria-current', 'location');
    else productLink.removeAttribute('aria-current');
  }

  function queueFold() {
    if (!scrollFrame) scrollFrame = requestAnimationFrame(syncFold);
  }

  function measureFold() {
    const mobile = window.innerWidth < 768;
    foldY = Math.min(hero.offsetHeight * (mobile ? .12 : .18), mobile ? 104 : 160);
    featurePadding = parseFloat(getComputedStyle(features).paddingTop);
    const foldX = mobile ? 16 : Math.max(24, (hero.clientWidth - 1200) / 2);
    hero.style.setProperty('--hero-fold-x', `${foldX}px`);
    hero.style.setProperty('--hero-fold-y', `${foldY}px`);
    queueFold();
  }

  window.addEventListener('scroll', queueFold, { passive: true });
  window.addEventListener('pageshow', () => {
    measureFold();
    if (location.hash === '#features') {
      requestAnimationFrame(() => scrollToFeatures(false));
    }
  });
  window.addEventListener('hashchange', () => {
    if (location.hash === '#features') scrollToFeatures(false);
  });
  reducedMotion.addEventListener('change', queueFold);
  heroCopy.addEventListener('focusin', queueFold);
  heroCopy.addEventListener('focusout', queueFold);
  new ResizeObserver(measureFold).observe(hero);
  measureFold();

  // Align actual product content below the header, including the section padding.
  function scrollToFeatures(smooth = true) {
    const shouldFold = !reducedMotion.matches;
    const top = hero.offsetTop + hero.offsetHeight - (shouldFold ? foldY : 0)
      + featurePadding - header.offsetHeight - 24;
    // A direct fragment jump can pan the visual viewport separately on Duo.
    if (!smooth && document.documentElement.hasAttribute('data-side-controls')
      && window.visualViewport?.scale === 1 && visualViewport.offsetTop > 0) {
      hero.scrollIntoView({ block: 'start', behavior: 'instant' });
    }
    window.scrollTo({ top: Math.max(0, top), behavior: smooth && shouldFold ? 'smooth' : 'instant' });
  }
  productLink.addEventListener('click', (event) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (location.hash !== '#features') history.pushState(null, '', '#features');
    scrollToFeatures();
  });
}

const imageReadiness = new WeakMap();

function prepareImage(image) {
  const previous = imageReadiness.get(image);
  if (previous?.state === 'pending') return previous.promise;
  if (previous?.state === 'ready' && previous.source === (image.currentSrc || image.src)
    && image.complete && image.naturalWidth > 0) return previous.promise;
  imageReadiness.delete(image);
  image.loading = 'eager';
  let cancel;
  let job;
  const promise = new Promise((resolve, reject) => {
    let settled = false;
    let decoding = false;
    let decodeTimer;
    const usable = () => image.complete && image.naturalWidth > 0;
    const finish = (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(loadTimer);
      clearTimeout(decodeTimer);
      image.removeEventListener('load', loaded);
      image.removeEventListener('error', failed);
      job.state = error ? 'failed' : 'ready';
      job.source = image.currentSrc || image.src;
      if (error) reject(error);
      else resolve();
    };
    const failed = () => finish(new Error('Image unavailable'));
    const loaded = () => {
      if (settled || decoding) return;
      if (!usable()) return failed();
      decoding = true;
      // Some browsers reject or delay decode() even after a usable load event.
      decodeTimer = setTimeout(() => { if (usable()) finish(); }, 1200);
      Promise.resolve().then(() => image.decode?.()).then(() => {
        if (usable()) finish();
        else failed();
      }).catch(() => { if (usable()) finish(); else failed(); });
    };
    const loadTimer = setTimeout(() => {
      if (usable()) finish();
      else finish(new Error('Image load timed out'));
    }, 15000);
    cancel = () => finish(new DOMException('Image request replaced', 'AbortError'));
    image.addEventListener('load', loaded);
    image.addEventListener('error', failed);
    if (image.complete) queueMicrotask(loaded);
  });
  job = { promise, cancel, state: 'pending', source: image.currentSrc || image.src };
  imageReadiness.set(image, job);
  promise.catch(() => {
    if (imageReadiness.get(image) === job) imageReadiness.delete(image);
  });
  return promise;
}

function reloadImage(image, version) {
  imageReadiness.get(image)?.cancel();
  imageReadiness.delete(image);
  const freshURL = (value) => {
    const url = new URL(value, document.baseURI);
    url.searchParams.set('retry', version);
    return url.href;
  };
  for (const source of image.closest('picture')?.querySelectorAll('source[srcset]') || []) {
    source.srcset = source.srcset.split(',').map((candidate) => {
      const [url, descriptor] = candidate.trim().split(/\s+/);
      return `${freshURL(url)}${descriptor ? ` ${descriptor}` : ''}`;
    }).join(', ');
  }
  image.src = freshURL(image.getAttribute('src'));
  image.dispatchEvent(new Event('imagerequestchange'));
}

function preparePanel(panel) {
  const image = panel.querySelector('img');
  return image ? prepareImage(image) : Promise.resolve();
}

for (const region of document.querySelectorAll('[data-carousel]')) {
  const isScene = region.dataset.carousel === 'scene';
  const tabList = region.querySelector('[data-tabs]');
  const tabs = tabList ? Array.from(tabList.querySelectorAll('[role="tab"]')) : [];
  const panels = Array.from(region.querySelectorAll(isScene ? '.scene-panel' : '.screen-panel'));
  const videos = region.querySelectorAll('.screen-panel video');
  const presentation = tabList || region.querySelector('.hero-media');
  const toggle = region.querySelector(`[data-carousel-toggle="${region.dataset.carousel}"]`);
  const interval = isScene ? 6000 : 5000;
  const readyPanels = new Set();
  const failedPanels = new Set();
  const warmingPanels = new Map();
  const loadingStatus = region.querySelector('.scene-loading-status');
  const retryButton = region.querySelector('.scene-loading-retry');
  let sceneAttempt = 0;
  let firstSceneShown = false;
  let slowTimer;
  let activePanel = panels.find((panel) => !panel.hidden) || panels[0];
  let layers = [activePanel];
  let animations = [];
  let latestSelection = 0;
  let transitionVersion = 0;
  let transitioning = false;
  let pendingSelection = null;
  let rotationTimer = null;
  let inView = false;
  let userPaused = Boolean(toggle) && reducedMotion.matches;
  let focusFromPointer = false;
  let keyboardFocusWithin = region.contains(document.activeElement)
    && document.activeElement.matches(':focus-visible');

  function setSceneState(state) {
    if (!isScene) return;
    clearTimeout(slowTimer);
    region.dataset.sceneState = state;
    header.dataset.sceneState = state;
    presentation.setAttribute('aria-busy', String(state === 'loading'));
    retryButton.hidden = state !== 'error';
    loadingStatus.textContent = state === 'error' ? '图片暂未加载' : '图片加载中';
    if (state === 'loading') {
      slowTimer = setTimeout(() => {
        loadingStatus.textContent = '图片加载较慢';
        retryButton.hidden = false;
      }, 8000);
    }
  }

  function restoreFirstScene() {
    if (!isScene || firstSceneShown) return;
    const candidate = readyPanels.has(activePanel) ? activePanel
      : failedPanels.has(activePanel) ? panels.find((panel) => readyPanels.has(panel)) : null;
    if (candidate) {
      firstSceneShown = true;
      activePanel = candidate;
      settleLayers();
      updateAccessibility();
      setSceneState('ready');
      scheduleRotation();
      window.setTimeout(warmRemaining, 600);
    } else if (failedPanels.has(activePanel)) {
      setSceneState('error');
      const fallback = panels.find((panel) => !failedPanels.has(panel));
      if (fallback) warmPanel(fallback);
    }
  }

  function updateIndicator() {
    if (!tabList) return;
    const activeTab = tabs[panels.indexOf(activePanel)];
    tabList.style.setProperty('--indicator-x', `${activeTab.offsetLeft}px`);
    tabList.style.setProperty('--indicator-width', `${activeTab.offsetWidth}px`);
  }

  function updateAccessibility() {
    panels.forEach((panel, index) => {
      const selected = panel === activePanel;
      if (tabs[index]) {
        tabs[index].setAttribute('aria-selected', String(selected));
        tabs[index].tabIndex = selected ? 0 : -1;
      }
      panel.setAttribute('aria-hidden', String(!selected));
      panel.inert = !selected;
    });
  }

  function updateToggle() {
    if (!toggle) return;
    toggle.hidden = false;
    toggle.setAttribute('aria-pressed', String(userPaused));
    toggle.setAttribute('aria-label', `${userPaused ? '播放' : '暂停'}${isScene ? '场景' : '功能截图'}自动轮播`);
    toggle.setAttribute('aria-controls', panels.map((panel) => panel.id).join(' '));
  }

  function clearRotationTimer() {
    if (rotationTimer !== null) window.clearTimeout(rotationTimer);
    rotationTimer = null;
  }

  function cancelPendingAutomaticSelection() {
    if (pendingSelection?.source !== 'auto') return;
    latestSelection++;
    pendingSelection = null;
    presentation.removeAttribute('aria-busy');
  }

  function carouselVisible() {
    return inView && !document.hidden && !document.querySelector('.calendar-preview[open]');
  }

  function environmentAllowsRotation() {
    return panels.length > 1 && (Boolean(toggle) || !reducedMotion.matches)
      && !userPaused && carouselVisible() && !keyboardFocusWithin;
  }

  // The screenshot stays underneath until the active recording actually plays.
  videos.forEach((video) => {
    video.addEventListener('playing', () => { video.dataset.playing = ''; });
    video.addEventListener('error', () => { delete video.dataset.playing; });
  });

  function updateMotion() {
    if (!isScene) {
      const connection = navigator.connection;
      const canPlay = carouselVisible() && readyPanels.has(activePanel) && !reducedMotion.matches
        && !connection?.saveData && !['slow-2g', '2g', '3g'].includes(connection?.effectiveType);
      videos.forEach((video) => {
        if (!canPlay || !activePanel.contains(video)) {
          if (!video.paused) video.pause();
          if (!canPlay) delete video.dataset.playing;
        } else if (video.paused && !video.error) {
          video.muted = true;
          if (!video.hasAttribute('src')) video.src = video.dataset.src;
          video.play().catch(() => { if (video.paused) delete video.dataset.playing; });
        }
      });
      return;
    }
    const playing = !reducedMotion.matches && environmentAllowsRotation()
      && readyPanels.has(activePanel);
    presentation.dataset.motion = playing ? 'running' : 'paused';
    panels.forEach((panel) => {
      if (reducedMotion.matches || panel.hidden) delete panel.dataset.zoom;
      else if (readyPanels.has(panel)) panel.dataset.zoom = '';
    });
  }

  function scheduleRotation() {
    clearRotationTimer();
    updateMotion();
    if (!environmentAllowsRotation()) {
      cancelPendingAutomaticSelection();
      return;
    }
    if (transitioning || pendingSelection || !readyPanels.has(activePanel)) return;
    rotationTimer = window.setTimeout(() => {
      rotationTimer = null;
      if (!environmentAllowsRotation() || transitioning || pendingSelection) return;
      const nextPanel = panels.map((_, offset) => panels[(panels.indexOf(activePanel) + offset + 1) % panels.length])
        .find((panel) => panel !== activePanel && !failedPanels.has(panel));
      if (nextPanel) selectPanel(nextPanel, 'auto');
    }, interval);
  }

  function settleLayers() {
    animations.forEach((animation) => animation.cancel());
    animations = [];
    panels.forEach((panel) => {
      panel.hidden = panel !== activePanel;
      if (panel.hidden) delete panel.dataset.zoom;
      panel.style.removeProperty('opacity');
      panel.style.removeProperty('z-index');
    });
    layers = [activePanel];
    transitioning = false;
  }

  function freezeLayers() {
    // Preserve the displayed frame when the user reverses a fade mid-transition.
    const opacity = layers.map((panel) => getComputedStyle(panel).opacity);
    layers.forEach((panel, index) => { panel.style.opacity = opacity[index]; });
    animations.forEach((animation) => animation.cancel());
    animations = [];
  }

  async function selectPanel(selectedPanel, source = 'manual') {
    if (source === 'auto' && !environmentAllowsRotation()) return;
    clearRotationTimer();
    const selection = ++latestSelection;
    pendingSelection = null;
    if (selectedPanel === activePanel) {
      presentation.removeAttribute('aria-busy');
      scheduleRotation();
      return;
    }
    pendingSelection = { selection, source };
    presentation.setAttribute('aria-busy', 'true');
    try {
      await preparePanel(selectedPanel);
    } catch {
      if (selection === latestSelection) {
        failedPanels.add(selectedPanel);
        pendingSelection = null;
        presentation.removeAttribute('aria-busy');
        scheduleRotation();
      }
      return;
    }
    if (selection !== latestSelection) return;
    pendingSelection = null;
    presentation.removeAttribute('aria-busy');
    readyPanels.add(selectedPanel);
    failedPanels.delete(selectedPanel);
    if (source === 'auto' && !environmentAllowsRotation()) {
      scheduleRotation();
      return;
    }

    freezeLayers();
    const version = ++transitionVersion;
    activePanel = selectedPanel;
    transitioning = true;
    if (!layers.includes(selectedPanel)) {
      selectedPanel.style.opacity = '0';
      selectedPanel.hidden = false;
      layers.push(selectedPanel);
    }
    updateAccessibility();
    updateIndicator();
    updateMotion();

    if (reducedMotion.matches || typeof selectedPanel.animate !== 'function') {
      settleLayers();
      scheduleRotation();
      return;
    }

    const targetLayer = layers.indexOf(selectedPanel);
    layers.forEach((panel, index) => {
      panel.style.zIndex = String(index + 1);
      // Keep lower layers opaque until the incoming image fully covers them.
      if (index < targetLayer) return;
      const from = Number(panel.style.opacity || 1);
      const to = panel === selectedPanel ? 1 : 0;
      if (Math.abs(from - to) < .001) return;
      animations.push(panel.animate([{ opacity: from }, { opacity: to }], {
        duration: isScene ? 1000 : 300,
        easing: isScene ? 'ease-in-out' : motionEase,
        fill: 'both',
      }));
    });
    await Promise.allSettled(animations.map((animation) => animation.finished));
    if (version === transitionVersion) {
      settleLayers();
      scheduleRotation();
    }
  }

  updateAccessibility();
  updateToggle();
  updateMotion();
  if (tabList) {
    tabList.hidden = false;
    updateIndicator();
    requestAnimationFrame(() => { tabList.dataset.motionReady = 'true'; });
    new ResizeObserver(updateIndicator).observe(tabList);
  }

  reducedMotion.addEventListener('change', () => {
    if (reducedMotion.matches) {
      userPaused = Boolean(toggle);
      updateToggle();
      cancelPendingAutomaticSelection();
      transitionVersion++;
      settleLayers();
    }
    scheduleRotation();
  });

  const visibilityObserver = new IntersectionObserver(([entry]) => {
    const nextInView = entry.isIntersecting && entry.intersectionRatio >= .2;
    if (inView === nextInView) return;
    inView = nextInView;
    scheduleRotation();
  }, { threshold: [0, .2] });
  visibilityObserver.observe(isScene ? region : region.querySelector('.phone'));
  if (videos.length) navigator.connection?.addEventListener?.('change', updateMotion);
  document.addEventListener('visibilitychange', scheduleRotation);
  document.addEventListener('calendarpreviewchange', scheduleRotation);

  // A pointer-created focus must not keep the carousel paused after a tap.
  // Listen outside the region too, so Tab can enter after earlier mouse use.
  document.addEventListener('keydown', () => { focusFromPointer = false; }, { capture: true });
  region.addEventListener('focusin', (event) => {
    keyboardFocusWithin = !focusFromPointer && event.target.matches(':focus-visible');
    scheduleRotation();
  });
  region.addEventListener('focusout', () => {
    queueMicrotask(() => {
      keyboardFocusWithin = !focusFromPointer && region.contains(document.activeElement)
        && document.activeElement.matches(':focus-visible');
      scheduleRotation();
    });
  });
  region.addEventListener('keydown', (event) => {
    if (['Tab', 'ArrowRight', 'ArrowLeft', 'Home', 'End', 'Enter', ' '].includes(event.key)) {
      keyboardFocusWithin = true;
      scheduleRotation();
    }
  });
  region.addEventListener('pointerdown', () => {
    focusFromPointer = true;
    keyboardFocusWithin = false;
    scheduleRotation();
  }, { passive: true });

  if (toggle) {
    toggle.addEventListener('click', () => {
      userPaused = !userPaused;
      updateToggle();
      scheduleRotation();
    });
  }

  async function warmPanel(panel) {
    if (warmingPanels.has(panel)) return;
    const attempt = sceneAttempt;
    warmingPanels.set(panel, attempt);
    try {
      await preparePanel(panel);
      if (attempt !== sceneAttempt) return;
      readyPanels.add(panel);
      failedPanels.delete(panel);
      restoreFirstScene();
      if (rotationTimer === null) scheduleRotation();
    } catch {
      if (attempt !== sceneAttempt) return;
      failedPanels.add(panel);
      restoreFirstScene();
    } finally {
      if (warmingPanels.get(panel) === attempt) warmingPanels.delete(panel);
    }
  }
  const warmAll = () => {
    if (navigator.connection?.saveData) return;
    panels.forEach((panel) => {
      const image = panel.querySelector('img');
      if (image && panel !== activePanel) image.fetchPriority = 'low';
      warmPanel(panel);
    });
  };
  // Wait for the first photograph, then fetch one backup at a time. A slow
  // image must not make every scene compete for the same mobile connection.
  let warmingRemaining = false;
  async function warmRemaining() {
    if (warmingRemaining || navigator.connection?.saveData || reducedMotion.matches) return;
    warmingRemaining = true;
    const attempt = sceneAttempt;
    try {
      for (const panel of panels) {
        if (attempt !== sceneAttempt) break;
        if (panel === activePanel || readyPanels.has(panel) || failedPanels.has(panel)) continue;
        panel.querySelector('img').fetchPriority = 'low';
        await warmPanel(panel);
      }
    } finally {
      warmingRemaining = false;
    }
  }
  // A request may succeed after our timeout, including a product screenshot.
  // Its late load event must restore readiness and restart the carousel.
  panels.forEach((panel) => {
    panel.querySelector('img')?.addEventListener('load', () => warmPanel(panel));
  });
  // The initial image must also be ready before its first countdown begins.
  if (isScene) {
    // The small inline loader can already have displayed the first photograph.
    // Taking over the carousel must not hide that usable image again.
    if (region.dataset.sceneState !== 'ready') setSceneState('loading');
    panels.forEach((panel) => {
      const image = panel.querySelector('img');
      image?.addEventListener('error', () => {
        readyPanels.delete(panel);
        failedPanels.add(panel);
        if (panel === activePanel) {
          firstSceneShown = false;
          setSceneState('loading');
          restoreFirstScene();
        }
      });
    });
    window.addEventListener('pageshow', () => {
      panels.filter((panel) => {
        const image = panel.querySelector('img');
        return image?.complete && image.naturalWidth > 0;
      }).forEach(warmPanel);
    });
    retryButton.addEventListener('click', () => {
      sceneAttempt++;
      latestSelection++;
      transitionVersion++;
      clearRotationTimer();
      warmingPanels.clear();
      firstSceneShown = false;
      pendingSelection = null;
      setSceneState('loading');
      settleLayers();
      const version = `${Date.now()}-${sceneAttempt}`;
      // Keep successful backups; retry only the photograph the visitor needs.
      readyPanels.delete(activePanel);
      failedPanels.delete(activePanel);
      reloadImage(activePanel.querySelector('img'), version);
      warmPanel(activePanel);
      restoreFirstScene();
    });
    region.dispatchEvent(new Event('scenecontrollerready'));
    warmPanel(activePanel);
  }
  if (!isScene) {
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      warmPanel(activePanel);
      warmAll();
      observer.disconnect();
    }, { rootMargin: '200px' });
    observer.observe(tabList);
  }

  tabs.forEach((tab, index) => {
    tab.addEventListener('pointerenter', () => warmPanel(panels[index]), { passive: true });
    tab.addEventListener('focus', () => warmPanel(panels[index]));
    tab.addEventListener('click', (event) => {
      if (event.detail > 0) {
        focusFromPointer = true;
        keyboardFocusWithin = false;
      }
      selectPanel(panels[index]);
    });
    tab.addEventListener('keydown', (event) => {
      const targetIndices = {
        ArrowRight: (index + 1) % tabs.length,
        ArrowLeft: (index + tabs.length - 1) % tabs.length,
        Home: 0,
        End: tabs.length - 1,
      };
      const targetIndex = targetIndices[event.key];
      if (targetIndex === undefined) return;
      event.preventDefault();
      const nextTab = tabs[targetIndex];
      selectPanel(panels[targetIndex]);
      nextTab.focus({ preventScroll: true });
    });
  });
}

// Keep the photographed screen tied to the exact App screenshot, not generated text.
const photoMotion = document.querySelector('.scene-photo-motion');
const screenMap = document.querySelector('.scene-screen-map');
const screenButton = document.querySelector('.real-calendar-screen');
const calendarPreview = document.querySelector('.calendar-preview');

if (photoMotion && screenMap && screenButton && calendarPreview) {
  const photo = photoMotion.querySelector('picture > img');
  const screenshot = screenButton.querySelector('img');
  let screenshotReady = false;
  let photoReady = false;
  // Inner screen corners measured on the original 1672 x 941 photograph.
  const corners = [[1043.3, 392.9], [1147.2, 395.1], [1159.7, 546.2], [1056.7, 546.2]];
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = corners;
  const dx1 = x1 - x2, dx2 = x3 - x2, dx3 = x0 - x1 + x2 - x3;
  const dy1 = y1 - y2, dy2 = y3 - y2, dy3 = y0 - y1 + y2 - y3;
  const denominator = dx1 * dy2 - dx2 * dy1;
  const g = (dx3 * dy2 - dx2 * dy3) / denominator;
  const h = (dx1 * dy3 - dx3 * dy1) / denominator;
  const a = x1 - x0 + g * x1, b = x3 - x0 + h * x3;
  const d = y1 - y0 + g * y1, e = y3 - y0 + h * y3;
  function fitScreen() {
    const width = photoMotion.clientWidth, height = photoMotion.clientHeight;
    if (!width || !height) return;
    const scale = Math.max(width / 1672, height / 941);
    // Paint the full-resolution screenshot near its final display size before
    // applying perspective. Large 3D downscales undersample fine Chinese text.
    const frameWidth = Math.ceil(120 * scale);
    const frameHeight = frameWidth * 1100 / 736;
    screenButton.style.setProperty('--screen-render-scale', frameWidth / 736);
    screenButton.style.transform = `matrix3d(${[
      a / frameWidth, d / frameWidth, 0, g / frameWidth,
      b / frameHeight, e / frameHeight, 0, h / frameHeight,
      0, 0, 1, 0, x0, y0, 0, 1,
    ].join(',')})`;
    const [x, y] = getComputedStyle(photo).objectPosition.split(' ').map(parseFloat);
    screenMap.style.setProperty('--screen-scale', scale);
    screenMap.style.setProperty('--screen-x', `${(width - 1672 * scale) * x / 100}px`);
    screenMap.style.setProperty('--screen-y', `${(height - 941 * scale) * y / 100}px`);
    screenMap.hidden = !(screenshotReady && photoReady);
  }
  new ResizeObserver(fitScreen).observe(photoMotion);
  fitScreen();
  let photoVersion = 0;
  let screenshotVersion = 0;
  const preparePhoto = () => {
    const version = ++photoVersion;
    prepareImage(photo).then(() => {
      if (version !== photoVersion) return;
      photoReady = true;
      fitScreen();
      if (!screenshotReady) prepareScreenshot();
    }).catch(() => {
      if (version !== photoVersion) return;
      photoReady = false;
      fitScreen();
    });
  };
  const prepareScreenshot = () => {
    const version = ++screenshotVersion;
    prepareImage(screenshot).then(() => {
      if (version !== screenshotVersion) return;
      screenshotReady = true;
      fitScreen();
    }).catch(() => {
      if (version !== screenshotVersion) return;
      screenshotReady = false;
      fitScreen();
    });
  };
  photo.addEventListener('load', preparePhoto);
  screenshot.addEventListener('load', prepareScreenshot);
  photo.addEventListener('imagerequestchange', () => {
    photoReady = false;
    fitScreen();
    preparePhoto();
  });
  screenshot.addEventListener('imagerequestchange', () => {
    screenshotReady = false;
    fitScreen();
    prepareScreenshot();
  });
  photo.addEventListener('error', () => { photoVersion++; photoReady = false; fitScreen(); });
  screenshot.addEventListener('error', () => { screenshotVersion++; screenshotReady = false; fitScreen(); });
  preparePhoto();

  const notifyPreview = () => document.dispatchEvent(new Event('calendarpreviewchange'));
  screenButton.addEventListener('click', () => {
    calendarPreview.querySelector('img').loading = 'eager';
    calendarPreview.showModal();
    document.documentElement.classList.add('has-preview');
    notifyPreview();
  });
  calendarPreview.querySelector('[data-close-preview]').addEventListener('click', () => calendarPreview.close());
  calendarPreview.addEventListener('click', (event) => {
    if (event.target !== calendarPreview) return;
    const box = calendarPreview.getBoundingClientRect();
    if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) calendarPreview.close();
  });
  calendarPreview.addEventListener('close', () => {
    document.documentElement.classList.remove('has-preview');
    notifyPreview();
  });
}
