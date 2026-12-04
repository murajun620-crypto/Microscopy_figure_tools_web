const studioFamilies=new Set(['Liberation Sans','Noto Sans JP']);
export function prepareStudioFamilies(settings){
 const families=new Set([settings.scaleBar?.fontFamily,settings.mapColorbar?.fontFamily,settings.panelLabel?.fontFamily,...(settings.additionalPanelLabels||[]).map(label=>label.fontFamily),...(settings.annotations||[]).map(annotation=>annotation.fontFamily)].filter(family=>studioFamilies.has(family)));
 if(!families.size||typeof FontFace!=='function')return Promise.resolve();
 return import('/plot_launcher_web/studio-fonts.mjs?v=studio-fonts-1').then(({ensureStudioFont})=>Promise.all([...families].map(ensureStudioFont)));
}
