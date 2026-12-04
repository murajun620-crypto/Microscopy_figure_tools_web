import test from 'node:test';
import assert from 'node:assert/strict';
import {defaultSettings,validateSettings} from '../core.js';
import {newAnnotation} from '../annotations.js';
import {setMiFiToImageFont,rebindStudioMiFiToProject} from '../studio-mifito-fonts.mjs';
import {createProject,readProject} from '../project.js';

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
