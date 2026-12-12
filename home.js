const tabList = document.querySelector('.preview-tabs');
const tabs = Array.from(tabList.querySelectorAll('[role="tab"]'));

function selectTab(selectedTab) {
  for (const tab of tabs) {
    const selected = tab === selectedTab;
    tab.setAttribute('aria-selected', String(selected));
    tab.tabIndex = selected ? 0 : -1;
    document.getElementById(tab.getAttribute('aria-controls')).hidden = !selected;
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
