for (const tabList of document.querySelectorAll('[data-tabs]')) {
  const tabs = Array.from(tabList.querySelectorAll('[role="tab"]'));
  let latestSelection = 0;

  async function selectTab(selectedTab) {
    const selection = ++latestSelection;
    const selectedPanel = document.getElementById(selectedTab.getAttribute('aria-controls'));
    const image = selectedPanel.querySelector('img');

    // Keep the current scene visible while a newly selected image loads.
    if (image && !image.complete) {
      image.loading = 'eager';
      try { await image.decode(); } catch { return; }
    }
    if (selection !== latestSelection) return;

    for (const tab of tabs) {
      const selected = tab === selectedTab;
      tab.setAttribute('aria-selected', String(selected));
      tab.tabIndex = selected ? 0 : -1;
      document.getElementById(tab.getAttribute('aria-controls')).hidden = !selected;
    }

    if (tabList.dataset.tabs === 'scene') {
      document.querySelector('.course-peek').hidden = selectedTab.dataset.scene !== 'fitness';
    }
  }

  tabList.hidden = false;

  for (const tab of tabs) {
    tab.addEventListener('click', () => selectTab(tab));
    tab.addEventListener('keydown', (event) => {
      const currentIndex = tabs.indexOf(tab);
      const targetIndices = {
        ArrowRight: (currentIndex + 1) % tabs.length,
        ArrowLeft: (currentIndex + tabs.length - 1) % tabs.length,
        Home: 0,
        End: tabs.length - 1,
      };
      const targetIndex = targetIndices[event.key];
      if (targetIndex === undefined) return;

      event.preventDefault();
      const nextTab = tabs[targetIndex];
      selectTab(nextTab);
      nextTab.focus();
    });
  }
}
