import { copy, validateCrop, validateSettings } from './core.js?v=studio-font-size-1';
import { prepareCrop } from './crop-workflow.js?v=studio-font-size-1';
import { ANNOTATION_FONTS } from './annotations.js?v=studio-font-size-1';
import { MAX_PANEL_LABELS, PRIMARY_LABEL_ID, findPanelLabel, panelLabelId, panelLabels } from './panel-labels.js?v=ffbc761e0d41';
import { LABEL_TEXT_FIELDS, labelPositionChoices, labelTextModeChoices, labelTableButton, labelTableHeader, labelTableCell } from './label-table-ui.mjs?v=label-tables-1';

const fields=new Set(['calibration.pixelSize','calibration.unit','scaleBar.visible','scaleBar.length','scaleBar.unit','panelLabel.visible','panelLabel.text','panelLabel.subtext','mapColorbar.visible','mapColorbar.min','mapColorbar.max','mapColorbar.title','mapColorbar.unit','mapColorbar.labelGapPercent','mapColorbar.titleGapPercent','crop.x','crop.y','crop.width','crop.height']);
export const imageLabelEditorFields=[
 ['text','ラベル文字列','textarea',{maxLength:200}],['subtext','補足文字','textarea',{maxLength:200}],
 ['visible','ラベルを表示','checkbox'],['parentheses','括弧を付ける','checkbox'],
 ['anchor','位置','select',{choices:labelPositionChoices}],['textMode','入力形式','select',{choices:labelTextModeChoices}],
 ['fontFamily','フォント','select',{choices:ANNOTATION_FONTS}],['fontUnit','文字サイズの単位','select',{choices:[['pt','pt'],['percent','短辺の%']]}],
 ['fontPt','文字サイズ (pt)','number',{min:.1,max:200,step:'any'}],['fontPercent','文字サイズ（短辺の%）','number',{min:.1,max:20,step:'any'}],
 ['bold','太字','checkbox'],['italic','斜体','checkbox'],['underline','下線','checkbox'],
 ['color','文字色','color'],['background','個別背景を表示','checkbox'],['backgroundColor','背景色','color'],
 ['opacity','背景の不透明度（%）','number',{min:0,max:100,step:'any',scale:100}],
 ['outsideTransparent','外側領域を透明','checkbox'],['outsideColor','外側領域の色','color']
];
const editableLabelFields=new Set(imageLabelEditorFields.map(([key])=>key));
const labelPath=(id,key)=>id===PRIMARY_LABEL_ID?`panelLabel.${key}`:`panelLabel.${id}.${key}`;
export const imageTableInputId=(id,path)=>`imageTable_${id}_${path.replaceAll('.','_')}`;
export const additionalLabelTablePaths=settings=>(settings.additionalPanelLabels??[]).flatMap(({id})=>LABEL_TEXT_FIELDS.map(key=>labelPath(id,key)));
function tableLabelField(path){
 const match=/^panelLabel\.(?:([a-zA-Z0-9-]+)\.)?(visible|text|subtext)$/.exec(path);
 return match?{id:match[1]??PRIMARY_LABEL_ID,key:match[2]}:null;
}
export function prepareImageLabelEdit(item,id,patch){
 const settings=copy(item.settings),label=findPanelLabel(settings,id);
 if(!label||Object.keys(patch).some(key=>!editableLabelFields.has(key)))throw new Error('編集するパネルラベルを確認してください。');
 Object.assign(label,patch);
 if(Object.hasOwn(patch,'anchor'))label.position=null;
 return validateSettings(settings,item.width,item.height);
}
export function prepareImageTableEdit(item,path,value){
  const target=tableLabelField(path);
  if(target)return prepareImageLabelEdit(item,target.id,{[target.key]:value});
  if(!fields.has(path))throw new Error('画像表の設定項目が不正です。');
  const settings=copy(item.settings),[section,key]=path.split('.');
  if(section==='crop'){
    const crop={...settings.crop,[key]:value};
    validateCrop(crop,item.width,item.height);
    return prepareCrop([item],item,crop,'individual')[0].settings;
  }
  if(section==='calibration'){
    if(key==='pixelSize')settings.calibration=value===null?null:{pixelSize:value,unit:settings.calibration?.unit??'µm'};
    else{if(!settings.calibration)throw new Error('先に校正値を入力してください。');settings.calibration.unit=value;}
  }else settings[section][key]=value;
  return validateSettings(settings,item.width,item.height);
}

const $=id=>document.getElementById(id),units=['nm','µm','mm'];
function valueOf(item,path){
 const target=tableLabelField(path);
 if(target)return findPanelLabel(item.settings,target.id)?.[target.key];
 const [section,key]=path.split('.');
 return path==='enabled'?item.enabled:item.settings[section]?.[key];
}
const fieldPending=(item,path,input)=>{
  const value=valueOf(item,path);
  if(input.type==='checkbox')return input.checked!==value;
  if(input.type==='number')return input.value===''?value!==null&&value!==undefined:Number(input.value)!==value;
  return input.value!==String(value??(path==='calibration.unit'?'µm':''));
};
export class ImageSettingsTable {
  constructor(api){
    this.api=api;this.rows=new Map();this.editing=false;
    this.leadingColumns=[
      ['No.',row=>row.number],['対象',row=>this.field(row,'enabled','一括保存の対象','checkbox')],
      ['画像',row=>{
        const controls=document.createElement('div');controls.className='label-table-image';
        row.name=document.createElement('button');row.name.type='button';row.name.className='image-table-name label-table-image-name';
        row.name.onclick=()=>this.api.select(row.item);
        row.addLabel=labelTableButton(document,'ラベル追加');
        row.addLabel.onclick=()=>this.api.addLabel(row.item);
        controls.append(row.name,row.addLabel);
        return controls;
      }]
    ];
    this.trailingColumns=[
      ['校正値（1 px）',row=>this.group(this.field(row,'calibration.pixelSize','校正値','number',{min:0,step:'any',nullable:true}),this.field(row,'calibration.unit','校正の単位','select',{choices:units}))],
      ['スケールバー',row=>this.group(this.field(row,'scaleBar.visible','バー表示','checkbox'),this.field(row,'scaleBar.length','バーの長さ','number',{min:0,step:'any',nullable:true}),this.field(row,'scaleBar.unit','バーの単位','select',{choices:units}))],
      ['カラーバー',row=>this.field(row,'mapColorbar.visible','カラーバー表示','checkbox')],
      ['最小値',row=>this.field(row,'mapColorbar.min','カラーバー最小値','number',{step:'any'})],
      ['最大値',row=>this.field(row,'mapColorbar.max','カラーバー最大値','number',{step:'any'})],
      ['元画像サイズ',row=>{row.size=document.createElement('span');return row.size;},true],
      ...[['x','トリミングX'],['y','トリミングY'],['width','トリミング幅'],['height','トリミング高さ']].map(([key,label])=>[`${label}（px）`,row=>this.field(row,`crop.${key}`,label,'number',{min:key==='x'||key==='y'?0:1,step:1}),true]),
      ['マップ名',row=>this.field(row,'mapColorbar.title','マップ名','text',{maxLength:100}),true],
      ['マップの単位',row=>this.field(row,'mapColorbar.unit','マップの単位','text',{maxLength:30}),true],
      ['目盛数字の余白（%）',row=>this.field(row,'mapColorbar.labelGapPercent','目盛数字の余白','number',{min:0,max:20,step:.1}),true],
      ['名称・単位の余白（%）',row=>this.field(row,'mapColorbar.titleGapPercent','名称・単位の余白（未入力はAuto）','number',{min:0,max:20,step:.1,nullable:true}),true],
      ['設定',row=>{const edit=labelTableButton(document,'編集');edit.onclick=()=>this.api.select(row.item);return edit;}]
    ];
    $('toggleImageTable').onclick=()=>this.setCollapsed(!$('imageTableContent').hidden);
    $('imageTableDetails').onchange=()=>this.syncView();this.syncView();
  }
  syncColumns(count){
    if(this.columnCount===count)return;
    this.columnCount=count;
    this.rows.clear();$('imageTableBody').replaceChildren();
    this.columns=[...this.leadingColumns,...Array.from({length:count},(_,index)=>[
      'ラベル'+(index+1),row=>this.labelCell(row,index),false,index
    ]),...this.trailingColumns];
    this.batchButtons=[];
    const head=document.createElement('tr');
    for(const [label,,detail,index] of this.columns){
      const th=document.createElement('th');th.scope='col';
      if(index===undefined)th.textContent=label;
      else this.batchButtons.push(labelTableHeader(th,index,()=>this.editLabelColumn(index)));
      if(detail)th.dataset.imageDetail='';
      head.append(th);
    }
    $('imageTableHead').replaceChildren(head);
  }
  editLabelColumn(index){
    const targets=this.api.items().flatMap(item=>{
      const label=panelLabels(item.settings)[index];
      return label?[{item,id:panelLabelId(label,index)}]:[];
    });
    this.api.openLabels(targets,index,true);
  }
  labelCell(row,index){
    const label=panelLabels(row.item.settings)[index];
    if(!label)return document.createTextNode('—');
    const id=panelLabelId(label,index),name='ラベル'+(index+1),edit=labelTableButton(document,'詳細',name+'の詳細設定');
    edit.setAttribute('aria-haspopup','dialog');
    edit.onclick=()=>this.api.openLabels([{item:row.item,id}],index,false);
    return labelTableCell(this.field(row,labelPath(id,'visible'),name+'を表示','checkbox'),
      this.field(row,labelPath(id,'text'),name+'の文字列','textarea',{maxLength:200}),
      this.field(row,labelPath(id,'subtext'),name+'の補足文字','textarea',{maxLength:200}),edit);
  }
  group(...inputs){const box=document.createElement('span');box.className='image-table-fields';box.append(...inputs);return box;}
  field(row,path,label,type,options={}){
    const input=document.createElement(type==='select'||type==='textarea'?type:'input');
    if(type==='select')for(const choice of options.choices)input.add(new Option(choice,choice));
    else if(type==='textarea'){input.rows=1;input.spellcheck=false;}
    else input.type=type;
    for(const key of ['min','max','step','maxLength'])if(options[key]!==undefined)input[key]=options[key];
    input.dataset.imageField=path;input.id=imageTableInputId(row.item.id,path);
    input.setAttribute('aria-label',`表の${row.item.name}の${label}`);input.title=label;
    row.fields.set(path,{input,options});
    input.addEventListener('keydown',event=>{if(event.key==='Enter'&&!event.isComposing&&!event.shiftKey&&['INPUT','TEXTAREA'].includes(input.tagName)){
      event.preventDefault();input.blur();
      // Restored raw text has no browser dirty flag, so blur may not emit change.
      if(!this.editing&&!this.api.busy()&&fieldPending(row.item,path,input))input.dispatchEvent(new Event('change',{bubbles:true}));
    }});
    input.addEventListener('change',async()=>{
      if(this.api.busy()||this.editing)return;
      this.editing=true;
      try{
        if(!input.checkValidity())throw new Error(`${label}の入力値が範囲外です。`);
        const value=type==='checkbox'?input.checked:type==='number'?(input.value===''&&options.nullable?null:input.value===''?NaN:input.valueAsNumber):input.value;
        if(type==='number'&&value!==null&&!Number.isFinite(value))throw new Error(`${label}を数値で入力してください。`);
        await this.api.edit(row.item,path,value);
      }catch(error){this.api.notify(`${row.item.name}：${error.message}`,true);}
      finally{this.editing=false;this.sync(true);}
    });return input;
  }
  get pending(){
    for(const row of this.rows.values())for(const [path,{input}] of row.fields){
      if(fieldPending(row.item,path,input))return true;
    }
    return false;
  }
  sync(force=false){
    const items=this.api.items(),ids=new Set(items.map(item=>item.id));$('imageTablePanel').hidden=!items.length;
    this.syncColumns(items.reduce((count,item)=>Math.max(count,panelLabels(item.settings).length),1));
    $('imageTableSummary').textContent=`${items.length}枚 · 保存対象 ${items.filter(item=>item.enabled).length}枚`;
    for(const [id,row] of this.rows)if(!ids.has(id)){row.tr.remove();this.rows.delete(id);}
    for(const [index,item] of items.entries()){
      let row=this.rows.get(item.id);
      const labels=panelLabels(item.settings).map(panelLabelId).join('/');
      if(!row||row.labels!==labels){
        row?.tr.remove();
        const tr=document.createElement('tr');tr.dataset.imageId=item.id;const number=document.createElement('span');
        row={item,tr,number,fields:new Map(),labels};
        for(const [,create,detail] of this.columns){const td=document.createElement('td');if(detail)td.dataset.imageDetail='';td.append(create(row));tr.append(td);}
        this.rows.set(item.id,row);
      }
      row.item=item;if(row.number.textContent!==String(index+1))row.number.textContent=index+1;
      if(row.name.textContent!==item.name){row.name.textContent=item.name;row.name.title='クリックして個別表示・編集';row.name.setAttribute('aria-label',`表の${item.name}を個別編集`);}
      const size=`${item.width} × ${item.height}`;if(row.size.textContent!==size)row.size.textContent=size;row.tr.classList.toggle('selected',item===this.api.current());
      for(const [path,{input}] of row.fields){
        const value=valueOf(item,path);
        if(force||document.activeElement!==input){
          if(input.type==='checkbox'){if(input.checked!==value)input.checked=value;}
          else{const text=String(value??(path==='calibration.unit'?'µm':''));if(input.value!==text)input.value=text;}
        }
        const disabled=this.api.busy()||(!item.settings.calibration&&['calibration.unit','scaleBar.length','scaleBar.unit'].includes(path));if(input.disabled!==disabled)input.disabled=disabled;
      }
      for(const button of row.tr.querySelectorAll('button'))button.disabled=this.api.busy();
      row.addLabel.disabled=this.api.busy()||panelLabels(item.settings).length>=MAX_PANEL_LABELS;
      if($('imageTableBody').children[index]!==row.tr)$('imageTableBody').insertBefore(row.tr,$('imageTableBody').children[index]||null);
    }
    for(const button of this.batchButtons)button.disabled=this.api.busy()||!items.length;
    $('toggleImageTable').disabled=$('imageTableDetails').disabled=this.api.busy();this.syncView();
  }
  setCollapsed(collapsed){$('imageTableContent').hidden=collapsed;this.syncView();}
  syncView(){
    const collapsed=$('imageTableContent').hidden,button=$('toggleImageTable');button.textContent=collapsed?'＋':'−';button.setAttribute('aria-expanded',String(!collapsed));button.setAttribute('aria-label',collapsed?'画像設定表を開く':'画像設定表を閉じる');
    $('imageSettingsTable').dataset.details=String($('imageTableDetails').checked);
    $('editorPanel').classList.toggle('image-table-open',!$('imageTablePanel').hidden&&!collapsed);
  }
}
