const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const motionEase = 'cubic-bezier(.22, 1, .36, 1)';

async function preparePanel(panel) {
  const image = panel.querySelector('img');
  if (!image) return;
  image.loading = 'eager';
  try {
    await image.decode();
  } catch (error) {
    if (!image.complete || !image.naturalWidth) throw error;
  }
}

for (const region of document.querySelectorAll('[data-carousel]')) {
  const isScene = region.dataset.carousel === 'scene';
  const tabList = region.querySelector('[data-tabs]');
  const tabs = tabList ? Array.from(tabList.querySelectorAll('[role="tab"]')) : [];
  const panels = Array.from(region.querySelectorAll(isScene ? '.scene-panel' : '.screen-panel'));
  const presentation = tabList || region.querySelector('.hero-media');
  const toggle = region.querySelector(`[data-carousel-toggle="${region.dataset.carousel}"]`);
  const interval = isScene ? 6000 : 5000;
  const readyPanels = new Set();
  let activePanel = panels.find((panel) => !panel.hidden) || panels[0];
  let layers = [activePanel];
  let animations = [];
  let latestSelection = 0;
  let transitionVersion = 0;
  let transitioning = false;
  let pendingSelection = null;
  let rotationTimer = null;
  let inView = false;
  let userPaused = reducedMotion.matches;
  let focusFromPointer = false;
  let keyboardFocusWithin = region.contains(document.activeElement)
    && document.activeElement.matches(':focus-visible');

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

  function environmentAllowsRotation() {
    return Boolean(toggle) && !userPaused && inView && !document.hidden
      && !keyboardFocusWithin;
  }

  function updateSceneMotion() {
    if (!isScene) return;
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
    updateSceneMotion();
    if (!environmentAllowsRotation()) {
      cancelPendingAutomaticSelection();
      return;
    }
    if (transitioning || pendingSelection || !readyPanels.has(activePanel)) return;
    rotationTimer = window.setTimeout(() => {
      rotationTimer = null;
      if (!environmentAllowsRotation() || transitioning || pendingSelection) return;
      const nextPanel = panels[(panels.indexOf(activePanel) + 1) % panels.length];
      selectPanel(nextPanel, 'auto');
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
    updateSceneMotion();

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
  updateSceneMotion();
  if (tabList) {
    tabList.hidden = false;
    updateIndicator();
    requestAnimationFrame(() => { tabList.dataset.motionReady = 'true'; });
    new ResizeObserver(updateIndicator).observe(tabList);
  }

  reducedMotion.addEventListener('change', () => {
    if (reducedMotion.matches) {
      userPaused = true;
      updateToggle();
      cancelPendingAutomaticSelection();
      transitionVersion++;
      settleLayers();
    }
    scheduleRotation();
  });

  const visibilityObserver = new IntersectionObserver((entries) => {
    const entry = entries.find((item) => item.target === region);
    if (!entry) return;
    const nextInView = entry.isIntersecting && entry.intersectionRatio >= .2;
    if (inView === nextInView) return;
    inView = nextInView;
    scheduleRotation();
  }, { threshold: [0, .2] });
  visibilityObserver.observe(region);
  document.addEventListener('visibilitychange', scheduleRotation);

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

  const warmPanel = (panel) => {
    preparePanel(panel).then(() => {
      const wasReady = readyPanels.has(panel);
      readyPanels.add(panel);
      if (!wasReady && panel === activePanel) scheduleRotation();
    }).catch(() => {});
  };
  const warmAll = () => {
    if (navigator.connection?.saveData) return;
    panels.forEach((panel) => {
      const image = panel.querySelector('img');
      if (image && panel !== activePanel) image.fetchPriority = 'low';
      warmPanel(panel);
    });
  };
  // The initial image must also be ready before its first countdown begins.
  warmPanel(activePanel);
  if (isScene) {
    const scheduleWarm = () => {
      if ('requestIdleCallback' in window) window.requestIdleCallback(warmAll, { timeout: 1200 });
      else window.setTimeout(warmAll, 250);
    };
    if (document.readyState === 'complete') scheduleWarm();
    else window.addEventListener('load', scheduleWarm, { once: true });
  } else {
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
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
