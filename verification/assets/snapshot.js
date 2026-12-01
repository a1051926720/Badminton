window.layoutSnapshot = () => {
  const visible = element => Boolean(element && element.getClientRects().length && getComputedStyle(element).visibility !== 'hidden');
  const round = value => Math.round(value * 100) / 100;
  const rect = element => {
    const box = element.getBoundingClientRect(), style = getComputedStyle(element);
    return { x:round(box.x), y:round(box.y), width:round(box.width), height:round(box.height),
      fontSize:style.fontSize, fontWeight:style.fontWeight, background:style.backgroundColor };
  };
  const selectors = ['.top','.user-bar','main','.bottom-tabs','#feeRules','#courtText','#today','#clearInput',
    '#importCourts','#people','#manualTotal','#rosterText','#loginDialog','#archiveEditorDialog',
    '#calendarGrid','#attendanceTable','#statsFeeTable','#arenaCard','#arenaCanvas','#arenaTools'];
  const boxes = Object.fromEntries(selectors.map(selector => [selector,document.querySelector(selector)])
    .filter(([,element]) => visible(element)).map(([selector,element]) => [selector,rect(element)]));
  const tableAlignment = [...document.querySelectorAll('.app-table')].filter(visible).every(table => {
    const heads = [...(table.tHead?.rows[0]?.cells || [])], cells = [...(table.tBodies[0]?.rows[0]?.cells || [])];
    return cells.length !== heads.length || heads.every((head,index) => Math.abs(head.getBoundingClientRect().left-cells[index].getBoundingClientRect().left)<1);
  });
  return { width:innerWidth,height:innerHeight,dpr:devicePixelRatio,scrollY:round(scrollY),
    scrollWidth:document.documentElement.scrollWidth,secure:isSecureContext,crypto:Boolean(crypto.subtle),
    role:currentRole,source:activeDataset,version:document.querySelector('.footnote').textContent,
    tableAlignment,boxes,total:$('total').textContent,average:$('manualAverage').textContent };
};
