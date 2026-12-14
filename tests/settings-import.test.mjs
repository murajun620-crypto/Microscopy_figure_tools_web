import test from 'node:test';
import assert from 'node:assert/strict';
import {defaultSettings, scaleBarPixels, serializeProject, sessionProject, LIMITS} from '../core.js';
import {panelParts} from '../render.js';
import {readSettingsFiles, matchSettingsImages, checkSettingsImages, checkSettingsSize} from '../settings-import.mjs';

const json = (data,name='settings.json') => new File(['\uFEFF',JSON.stringify(data)],name);
const original = name => new File(['image bytes'],name);
function desktop(name='field.jpg',label='(c-2)') {
  return {
    schema_version:1,
    image:{path:'preview.svg', source_image_path:'C:\\data\\'+name, output_image_path:'C:\\out\\result_01.svg',width:800,height:600},
    crop:{enabled:true,left:80,top:0,right:680,bottom:600,aspect_mode:'1:1',aspect_application:'selection'},
    calibration:{is_calibrated:true,length_per_pixel:0.25,unit:'um'},
    scale_bar:{visible:true,length:25,unit:'um',position_preset:'bottom-right',placement_mode:'inside',
      use_custom_position:false,custom_position:{x:300,y:400},line_width_ratio_percent:0.8,line_color:'#FFFFFF'},
    label:{visible:true,font_ratio_percent:8,color:'#FFFFFF',text_gap_ratio_percent:1},
    background:{visible:true,color:'#000000',opacity_percent:50},
    layout:{edge_margin_ratio_percent:3},
    panel_label:{visible:true,text:label,supplemental_text:'Sample',use_parentheses:true,
      position_preset:'top-left',font_ratio_percent:8,background_visible:true,background_opacity_percent:65},
    output:{scale_factor:1,image_resampling:'smooth'},
  };
}

test('desktop JSON can be opened before the original without retaining its paths or using the rendered SVG',async()=>{
  const {records}=await readSettingsFiles([json(desktop())]);
  const {image,settings:s}=records[0];
  assert.deepEqual(image,{name:'field.jpg',width:800,height:600});
  assert.doesNotMatch(JSON.stringify(records),/data\\\\|result_01|preview\.svg/);
  assert.deepEqual(s.crop,{x:80,y:0,width:600,height:600});
  assert.equal(s.cropOptions.aspect,'1:1');
  assert.equal(s.calibration.unit,'µm');
  assert.equal(scaleBarPixels(s.calibration,s.scaleBar.length,s.scaleBar.unit),100);
  assert.equal(s.scaleBar.position,null);
  assert.equal(s.scaleBar.opacity,.5);
  assert.equal(s.panelLabel.fontUnit,'percent');
  assert.equal(s.panelLabel.opacity,.65);
  assert.deepEqual(panelParts(s.panelLabel),['(c-2)','Sample']);
  assert.deepEqual(matchSettingsImages(records,[],[]).missing,[image]);
  assert.throws(()=>matchSettingsImages(records,[original('result_01.svg')],[]),/名前が一致/);
});

test('multiple sidecars pair by original name, ignoring export counters and keeping distinct edits',async()=>{
  const a=desktop('first.jpg'),b=desktop('second.jpg','(b)');
  const exportedAgain=structuredClone(a);exportedAgain.image.output_image_path='result_02.svg';
  const variation=structuredClone(a);variation.scale_bar.length=10;
  const {records,duplicates}=await readSettingsFiles([json(a),json(b),json(exportedAgain),json(variation)]);
  assert.equal(duplicates,1);
  const first=original('FIRST.JPG'),second=original('second.jpg');
  assert.deepEqual(matchSettingsImages(records,[second],[]).missing.map(i=>i.name),['first.jpg']);
  const {targets,missing}=matchSettingsImages(records,[second,first],[]);
  assert.deepEqual(missing,[]);
  assert.deepEqual(targets.map(t=>t.file.name),[first.name,second.name,first.name]);
  assert.deepEqual(targets.map(t=>t.settings.scaleBar.length),[25,25,10]);
  assert.notEqual(targets[0].settings,targets[2].settings);
  checkSettingsImages(targets,[]);
});

test('match an open image by name and dimensions, never overwrite it twice or guess between duplicates',async()=>{
  const {records}=await readSettingsFiles([json(desktop()),json(desktop('field.jpg','(b)'))]);
  const image={name:'field.jpg',width:800,height:600,file:original('field.jpg')};
  const other={...image,name:'other.jpg'};
  const state=matchSettingsImages(records,[],[other,image],other);
  assert.equal(state.targets[0].item,image);
  assert.equal(state.targets[1].item,undefined);
  assert.equal(state.targets[1].file,image.file);
  assert.equal(matchSettingsImages(records,[],[{...image,height:900}]).missing.length,1);
  const copy={...image};
  assert.throws(()=>matchSettingsImages(records,[],[image,copy],image),/複数/);
  assert.equal(matchSettingsImages(records.slice(0,1),[],[image,copy],copy).targets[0].item,copy);
  assert.throws(()=>matchSettingsImages(records,[image.file,copy.file],[]),/同名/);
  const otherSource=desktop();otherSource.image.source_image_path='D:/elsewhere/field.jpg';
  await assert.rejects(readSettingsFiles([json(desktop()),json(otherSource)]),/分けて/);
});

test('unreadable settings, bad crop, missing data, wrong dimensions and oversized projects fail before commit',async()=>{
  await assert.rejects(readSettingsFiles([new File(['{'],'bad.json')]),/読み取れません/);
  await assert.rejects(readSettingsFiles([json({})]),/元画像/);
  const bad=desktop();bad.crop.right=900;
  await assert.rejects(readSettingsFiles([json(desktop()),json(bad)]),/トリミング/);
  const {records}=await readSettingsFiles([json(desktop())]);
  const {targets}=matchSettingsImages(records,[],[]);
  assert.throws(()=>checkSettingsImages(targets,[]),/元画像/);
  assert.throws(()=>checkSettingsSize(records[0].image,{width:600,height:600}),/800 × 600.*600 × 600/);
  assert.doesNotThrow(()=>checkSettingsSize(records[0].image,{width:800,height:600}));
  const large={name:'field.jpg',size:LIMITS.batchBytes};
  assert.throws(()=>checkSettingsImages([{file:large}],[{file:original('old.png')}]),/256 MB/);
});

test('Web settings and desktop batch settings preserve image order, selections and export formats',async()=>{
  const settings=defaultSettings(800,600);
  settings.panelLabel.text='(b)';
  const item={name:'b.png',width:800,height:600,enabled:false,settings};
  const single=await readSettingsFiles([json(serializeProject(settings,item))]);
  assert.equal(single.records[0].settings.panelLabel.text,'(b)');
  const data=sessionProject([item,{...item,name:'a.png',enabled:true}],settings.output,['svg','png']);
  data.items[1].project_data=desktop('a.png');
  data.items[1].source_path='C:\\data\\a.png';
  data.items[1].generated_label='(a)';
  const {records,formats}=await readSettingsFiles([json(data)]);
  assert.deepEqual(formats,['svg','png']);
  assert.deepEqual(records.map(r=>[r.image.name,r.enabled,r.settings.panelLabel.text]),[['b.png',false,'(b)'],['a.png',true,'(a)']]);
  assert.equal(records[1].settings.calibration.pixelSize,.25);
  await assert.rejects(readSettingsFiles([json(data),json(desktop())]),/1件ずつ/);
});
