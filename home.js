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

for (const tabList of document.querySelectorAll('[data-tabs]')) {
  const tabs = Array.from(tabList.querySelectorAll('[role="tab"]'));
  const panels = tabs.map((tab) => document.getElementById(tab.getAttribute('aria-controls')));
  const isScene = tabList.dataset.tabs === 'scene';
  let activeTab = tabs.find((tab) => tab.getAttribute('aria-selected') === 'true') || tabs[0];
  let activePanel = panels[tabs.indexOf(activeTab)];
  let layers = [activePanel];
  let animations = [];
  let latestSelection = 0;
  let transitionVersion = 0;

  function updateIndicator() {
    tabList.style.setProperty('--indicator-x', `${activeTab.offsetLeft}px`);
    tabList.style.setProperty('--indicator-width', `${activeTab.offsetWidth}px`);
  }

  function updateAccessibility() {
    tabs.forEach((tab, index) => {
      const selected = tab === activeTab;
      tab.setAttribute('aria-selected', String(selected));
      tab.tabIndex = selected ? 0 : -1;
      panels[index].setAttribute('aria-hidden', String(!selected));
      panels[index].inert = !selected;
    });
  }

  function settleLayers() {
    animations.forEach((animation) => animation.cancel());
    animations = [];
    panels.forEach((panel) => {
      panel.hidden = panel !== activePanel;
      panel.style.removeProperty('opacity');
      panel.style.removeProperty('z-index');
    });
    layers = [activePanel];
  }

  function freezeLayers() {
    // Preserve the displayed frame when the user reverses a fade mid-transition.
    const opacity = layers.map((panel) => getComputedStyle(panel).opacity);
    layers.forEach((panel, index) => { panel.style.opacity = opacity[index]; });
    animations.forEach((animation) => animation.cancel());
    animations = [];
  }

  async function selectTab(selectedTab) {
    const selection = ++latestSelection;
    if (selectedTab === activeTab) {
      tabList.removeAttribute('aria-busy');
      return;
    }
    const selectedPanel = panels[tabs.indexOf(selectedTab)];
    tabList.setAttribute('aria-busy', 'true');
    try {
      await preparePanel(selectedPanel);
    } catch {
      if (selection === latestSelection) tabList.removeAttribute('aria-busy');
      return;
    }
    if (selection !== latestSelection) return;
    tabList.removeAttribute('aria-busy');

    freezeLayers();
    const version = ++transitionVersion;
    activeTab = selectedTab;
    activePanel = selectedPanel;
    if (!layers.includes(selectedPanel)) {
      selectedPanel.style.opacity = '0';
      selectedPanel.hidden = false;
      layers.push(selectedPanel);
    }
    updateAccessibility();
    updateIndicator();

    if (reducedMotion.matches || typeof selectedPanel.animate !== 'function') {
      settleLayers();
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
        duration: isScene ? 440 : 300,
        easing: motionEase,
        fill: 'both',
      }));
    });
    await Promise.allSettled(animations.map((animation) => animation.finished));
    if (version === transitionVersion) settleLayers();
  }

  tabList.hidden = false;
  updateAccessibility();
  updateIndicator();
  requestAnimationFrame(() => { tabList.dataset.motionReady = 'true'; });
  new ResizeObserver(updateIndicator).observe(tabList);
  reducedMotion.addEventListener('change', () => {
    if (!reducedMotion.matches) return;
    transitionVersion++;
    settleLayers();
  });

  const warmPanel = (panel) => { preparePanel(panel).catch(() => {}); };
  const warmAll = () => {
    if (navigator.connection?.saveData) return;
    panels.forEach((panel) => {
      const image = panel.querySelector('img');
      if (image && panel !== activePanel) image.fetchPriority = 'low';
      warmPanel(panel);
    });
  };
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
    tab.addEventListener('click', () => { selectTab(tab); });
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
      selectTab(nextTab);
      nextTab.focus({ preventScroll: true });
    });
  });
}
