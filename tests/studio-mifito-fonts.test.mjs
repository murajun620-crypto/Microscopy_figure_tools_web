import test from 'node:test';
import assert from 'node:assert/strict';
import {defaultSettings,validateSettings} from '../core.js';
import {newAnnotation} from '../annotations.js';
import {setMiFiToImageFont,rebindStudioMiFiToProject} from '../studio-mifito-fonts.mjs';
import {createProject,readProject} from '../project.js';
import {buildPlan} from '../render.js';
import {studioSvgSize} from '../studio-size.mjs';

const context={font:'',measureText(text){
 const size=Number(this.font.match(/([\d.]+)px/)?.[1])||12;
 return {width:text.length*size*.6,fontBoundingBoxAscent:size*.9,fontBoundingBoxDescent:size*.24};
}};

test('Studio font choices survive save and reopen across MiFiTo labels, bars and annotations',async()=>{
 const settings=defaultSettings(300,200),id=crypto.randomUUID(),projectId=crypto.randomUUID();
 settings.additionalPanelLabels=[{...settings.panelLabel,id:crypto.randomUUID(),text:'Second'}];
 settings.annotations=[newAnnotation('text',{x:10,y:10})];
 const next=validateSettings(setMiFiToImageFont(settings,'Liberation Sans'),300,200);
 const file=new File(['unchanged image bytes'],'native.png',{type:'image/png'});
 const project=await createProject([{id,file,name:file.name,width:300,height:200,settings:next,enabled:true}],0,{figureStudioProjectId:crypto.randomUUID(),formats:['png'],dpi:600,colorMode:'simple',includeSettings:true});
 const restored=await readProject(await rebindStudioMiFiToProject(project,{projectId}));
 const image=restored.images[0],styles=[image.settings.scaleBar,image.settings.mapColorbar,image.settings.panelLabel,...image.settings.additionalPanelLabels,...image.settings.annotations];
 assert.ok(styles.every(style=>style.fontFamily==='Liberation Sans'));
 assert.equal(image.figureStudioImageId,id);
 assert.equal(restored.ui.figureStudioProjectId,projectId);
 assert.equal(await image.blob.text(),'unchanged image bytes');
 assert.equal(settings.panelLabel.fontFamily,'Arial');
});

test('Studio point sizes survive MiFiTo save and apply to labels, bars and annotations at the output size',async()=>{
 const width=300,height=200,pointSize=12.5,settings=defaultSettings(width,height),id=crypto.randomUUID();
 settings.calibration={pixelSize:1,unit:'nm'};
 Object.assign(settings.scaleBar,{length:50,unit:'nm',anchor:'outside-bottom-center'});
 Object.assign(settings.mapColorbar,{visible:true,side:'bottom'});
 Object.assign(settings.panelLabel,{text:'Primary',fontUnit:'percent'});
 settings.additionalPanelLabels=[{...settings.panelLabel,id:crypto.randomUUID(),text:'Second',anchor:'top-right'}];
 settings.annotations=[newAnnotation('text',{x:10,y:10}),newAnnotation('distance',{x:40,y:70},{x:80,y:70})];
 settings.output.studioSize={axis:'width',mm:75};
 settings.output.sizeCm=5;
 const updated=setMiFiToImageFont(settings,'Arial',pointSize);
 const file=new File(['unchanged image bytes'],'native.png',{type:'image/png'});
 const blob=await createProject([{id,file,name:file.name,width,height,settings:updated,enabled:true}],0,{figureStudioProjectId:crypto.randomUUID(),formats:['png'],dpi:600,colorMode:'simple',includeSettings:true});
 const saved=(await readProject(blob)).images[0].settings;
 assert.equal(saved.scaleBar.fontPt,pointSize);
 assert.equal(settings.scaleBar.fontPt,undefined);
 assert.equal(settings.panelLabel.fontUnit,'percent');
 for(const forStudio of [false,true]){
  const plan=buildPlan(saved,context,true,2,true,{forStudio});
  const pointsPerPixel=forStudio?studioSvgSize(plan,saved.output.studioSize).widthMm/25.4*72/plan.width:
   saved.output.sizeCm/2.54*72/plan.width;
  const sizes=[...plan.annotations.map(box=>box.fontSize),...plan.mapColorbar.texts.map(text=>text.size),
   ...plan.measurements.flatMap(box=>box.primitives.filter(item=>item.type==='text').map(item=>item.fontSize))];
  assert.ok(sizes.length>=8);
  for(const size of sizes)assert.ok(Math.abs(size*pointsPerPixel-pointSize)<.015);
 }
 saved.output.content='colorbar';
 const bar=buildPlan(saved,context,true,1,true,{forStudio:true});
 const physical=studioSvgSize(bar,saved.output.studioSize);
 for(const {size} of bar.mapColorbar.texts)assert.ok(Math.abs(size*physical.widthMm/25.4*72/bar.width-pointSize)<.015);
});
