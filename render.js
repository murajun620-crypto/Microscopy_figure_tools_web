import {colorbarOnlyPlan} from './colorbar-only.mjs?v=studio-font-size-1';
import {richTextLayout,paintRichText,richTextSvg,prepareRichText} from './rich-text.mjs?v=5a795d503d07';
import { clamp, formatLength, outputMetrics, pyRound, rasterMetrics, scaleBarPixels } from './core.js?v=studio-font-size-1';
import { measurementLayout, annotationValue } from './annotations.js?v=studio-font-size-1';
import { paintMeasurements, measurementsSvg } from './annotation-render.js?v=5a795d503d07';
import { extendMapPlan, paintMapColorbar, mapColorbarSvg } from './map-colorbar.js?v=studio-font-size-1';
import {prepareStudioFamilies} from './studio-fonts.mjs?v=studio-fonts-1';
import {studioSvgSize} from './studio-size.mjs?v=5f27e729adf3';
import {panelLabels} from './panel-labels.js?v=ffbc761e0d41';

export const FONT = 'Arial';
export const font = size => `${size}px Arial, sans-serif`;
const pixels = (short, percent, minimum = 1) => Math.max(minimum, pyRound(short * percent / 100));
const rect = (x, y, width, height) => ({ x, y, width, height });
const alignX = (anchor, width, boxWidth, inset = 0) => anchor.endsWith('right') ? Math.max(0, width - boxWidth - inset) : anchor.endsWith('center') ? Math.max(0, Math.floor((width - boxWidth) / 2)) : inset;
const lengthText = formatLength;
export function panelParts(style, includeLabel = true) {
  let core = style.text.trim();
  while (core.startsWith('(') && core.endsWith(')') && core.slice(1, -1).trim()) core = core.slice(1, -1).trim();
  return [includeLabel && core ? (style.parentheses ? `(${core})` : core) : '', style.subtext.trim()];
}
function metrics(context, text, size, style={}) {
  context.font = `${style.italic?'italic ':''}${style.bold?'bold ':''}${size}px ${style.fontFamily||'Arial'}, sans-serif`; const m = context.measureText(text);
  const ascent = Math.max(Math.round(m.fontBoundingBoxAscent ?? size * 1854 / 2048),Math.ceil(m.actualBoundingBoxAscent ?? 0));
  const descent = Math.max(Math.round(m.fontBoundingBoxDescent ?? size * 434 / 2048),Math.ceil(m.actualBoundingBoxDescent ?? 0));
  const left = Math.floor(-(m.actualBoundingBoxLeft ?? 0)), right = Math.ceil(m.actualBoundingBoxRight ?? m.width);
  const top = -Math.ceil(m.actualBoundingBoxAscent ?? size * .75), bottom = Math.ceil(m.actualBoundingBoxDescent ?? size * .2);
  return { advance: pyRound(m.width), left, right, top, bottom, tightWidth: Math.max(0, right - left), tightHeight: Math.max(0, bottom - top), ascent, descent, height: ascent + descent };
}
function labelSource(text,style){
  // Python's former supplemental-label shorthand used \_ for subscripts.
  return style.textMode==='plain'?text:String(text).replace(/\$([^$]*)\$/g,(_,math)=>'$'+math.replace(/\\_(?=[{a-zA-Z0-9])/g,'_')+'$');
}
function textRuns(context, text, size, style={}) {
  const rich=richTextLayout(text,{...style,fontSize:size});
  if(rich)return {runs:[{rich,size,x:0,y:0}],advance:rich.width,left:0,top:0,width:rich.width,height:rich.height};
  const base = metrics(context, 'M', size,style); let x = 0, left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  const runs = [],lines=String(text).replace(/\r\n?/g,'\n').split('\n');let advance=0;
  lines.forEach((line,index)=>{
    x=0;
    const pieces=[{text:line,script:0}];
    for(const run of pieces){
      const runSize = run.script ? Math.max(1, pyRound(size * .7)) : size;
      const m = metrics(context, run.text, runSize,style), y = index*size*1.25+base.ascent + (run.script < 0 ? Math.max(1, pyRound(size * .25)) : run.script > 0 ? -Math.max(1, pyRound(size * .35)) : 0);
      runs.push({text:run.text,size:runSize,x,y,fontFamily:style.fontFamily||'Arial',bold:!!style.bold,italic:!!style.italic,underline:!!style.underline});
      left = Math.min(left, x + m.left); top = Math.min(top, y + m.top); right = Math.max(right, x + m.right); bottom = Math.max(bottom, y + m.bottom);
      x += m.advance;
    }
    advance=Math.max(advance,x);
  });
  return {runs,advance,left:runs.length?left:0,top:runs.length?top:0,width:runs.length?right-left:0,height:runs.length?Math.max(bottom-top,size*(lines.length-1)+size):0};
}

export async function prepareFigureText(settings){
 await prepareStudioFamilies(settings);
 if(settings.output.content==='colorbar')return;
 const entries=[];
 for(const label of panelLabels(settings))if(label.visible){const [main,sub]=panelParts(label);for(const text of [main,sub])if(text)entries.push({...label,text:labelSource(text,label)});}
 for(const annotation of settings.annotations??[])if(annotation.visible&&['text','distance','diameter'].includes(annotation.type))entries.push({...annotation,text:annotationValue(annotation,settings.calibration)});
 await prepareRichText(entries);
}

// Port of MainWindow._calculate_scale_bar_layout and _panel_label_layout.
// Output-scale rounding happens before layout, as in Qt, not after drawing.
export function buildPlan(settings, context, strict = false, scale = 1, includeLabel = true, options = {}) {
  const colorbarOnly=settings.output.content==='colorbar'||options.colorbarOnly;
  const visible=colorbarOnly?{...settings,scaleBar:{...settings.scaleBar,visible:false},panelLabel:{...settings.panelLabel,visible:false},additionalPanelLabels:[],annotations:[]}:settings;
  const layout=pixelsPerPoint=>{
    const plan=buildGeometry(visible,context,strict,scale,includeLabel,pixelsPerPoint);
    return colorbarOnly?colorbarOnlyPlan(plan,context):plan;
  };
  const bar=visible.scaleBar,map=visible.mapColorbar;
  const hasPointSize=panelLabels(visible).some(label=>label.visible&&label.fontUnit==='pt')||
    bar.fontPt!=null&&(bar.visible&&bar.showText&&bar.length&&visible.calibration||map?.visible&&map.style!=='bar-only');
  const pointSize = plan => {
    if (options.forStudio) {
      const physical = studioSvgSize(plan, settings.output.studioSize);
      return physical.bodyWidthMm / (plan.imageWidth??plan.crop.width*scale) * 72 / 25.4;
    }
    return settings.output.sizeCm / 2.54 * 72 / (settings.output.sizeAxis === 'height' ? plan.height : plan.width);
  };
  const finish=plan=>{
    if(!colorbarOnly)plan.measurements=measurementLayout(settings,plan,context,options.forStudio?1/pointSize(plan):undefined);
    return plan;
  };
  if(!hasPointSize)return finish(layout());
  // Text outside the image can change the completed dimensions.
  let plan = layout(), size = 1 / pointSize(plan);
  plan = layout(size);
  if (Math.abs(size * pointSize(plan) - 1) < .00005) return finish(plan);
  let low = 0, high = Math.max(size, 1);
  while (high < 1e6 && high * pointSize(layout(high)) < 1) high *= 2;
  if (high * pointSize(layout(high)) < 1) throw new Error('指定した文字が保存サイズに収まりません。画像の保存サイズを大きくしてください。');
  let best = plan, error = Infinity;
  for (let i = 0; i < 32; i++) {
    size = (low + high) / 2; plan = layout(size);
    const actual = size * pointSize(plan), difference = Math.abs(actual - 1);
    if (difference < error) { best = plan; error = difference; }
    if (difference < .00005) return finish(plan);
    if (actual < 1) low = size; else high = size;
  }
  if (error <= .00025) return finish(best);
  throw new Error('文字サイズを計算できません。保存サイズまたは文字サイズを調整してください。');
}
function buildGeometry(settings, context, strict, scale, includeLabel, pixelsPerPoint) {
  const { crop, scaleBar: bar } = settings;
  const width = crop.width * scale, imageHeight = crop.height * scale, short = Math.min(width, imageHeight);
  const barFontSize=bar.fontPt!=null&&pixelsPerPoint!==undefined?bar.fontPt*pixelsPerPoint:pixels(short,bar.fontPercent);
  const boxes = [], warnings = [];
  const barWidth=bar.visible&&settings.calibration&&bar.length?Math.max(1,pyRound(scaleBarPixels(settings.calibration,bar.length,bar.unit)*scale)):null;
  const tooWide=barWidth!==null&&barWidth>=width;
  if(tooWide){if(strict)throw new Error('スケールバーが画像の幅を超えています。長さを短くしてから保存してください。');warnings.push('トリミング済み：スケールバーが画像幅を超えるため表示していません。長さを短くしてください。');}
  if (barWidth!==null && !tooWide) {
    const fontSize = barFontSize, m = metrics(context, `${lengthText(bar.length)} ${bar.unit}`, fontSize,bar);
    const textWidth = bar.showText ? Math.max(m.advance, m.tightWidth) + Math.max(2, pyRound(fontSize * .12)) : 0;
    const textHeight = bar.showText ? m.height : 0, thickness = pixels(short, bar.thicknessPercent), gap = bar.showText ? pixels(short, bar.gapPercent, 0) : 0;
    const paddingX = Math.max(1, pyRound(fontSize * .2)), paddingTop = Math.max(1, pyRound(fontSize * .15)), paddingBottom = paddingTop + Math.max(1, pyRound(fontSize * .1));
    const contentWidth = Math.max(barWidth, textWidth), contentHeight = thickness + (bar.showText ? gap + textHeight : 0);
    const bgWidth = contentWidth + paddingX * 2, bgHeight = contentHeight + paddingTop + paddingBottom;
    const outside = bar.anchor.startsWith('outside-bottom'), verticalPadding = pixels(short, bar.verticalPaddingPercent, 0);
    const totalWidth = outside ? Math.min(width, Math.max(bar.background ? bgWidth : 0, contentWidth + pixels(short, .8) * 2)) : (bar.background ? bgWidth : contentWidth);
    const totalHeight = (outside ? verticalPadding : 0) + (bar.background ? bgHeight : contentHeight);
    const edge = bar.background ? 0 : pixels(short, bar.verticalPaddingPercent);
    const x = outside ? alignX(bar.anchor, width, totalWidth) : clamp(alignX(bar.anchor, width, totalWidth, edge), 0, Math.max(0, width - totalWidth));
    const y = outside ? imageHeight : clamp(bar.anchor.startsWith('bottom') ? imageHeight - totalHeight - edge : edge, 0, Math.max(0, imageHeight - totalHeight));
    const cx = outside ? Math.max(bar.background ? paddingX : pixels(short, .8), Math.floor((totalWidth - contentWidth) / 2)) : (bar.background ? paddingX : 0);
    const cy = (outside ? verticalPadding : 0) + (bar.background ? paddingTop : 0);
    const barY = !outside && bar.anchor.startsWith('bottom') ? cy + (bar.showText ? textHeight + gap : 0) : cy;
    const textY = !outside && bar.anchor.startsWith('bottom') ? cy : cy + thickness + gap;
    boxes.push({ kind:'scaleBar', anchor:bar.anchor, style:bar, x,y, width:totalWidth,height:totalHeight, band:outside ? 'bottom' : null, bandHeight:outside ? totalHeight : 0,
      backgroundRect:bar.background ? rect(cx-paddingX, cy-paddingTop, bgWidth,bgHeight) : null,
      barRect:rect(cx+Math.floor((contentWidth-barWidth)/2),barY,barWidth,thickness),
      // Center the visible glyphs on the bar, not the padded text allocation.
      runs:bar.showText ? [{ text:`${lengthText(bar.length)} ${bar.unit}`, size:fontSize, fontFamily:bar.fontFamily, x:cx+Math.floor((contentWidth-barWidth)/2)+barWidth/2-(m.left+m.right)/2, y:textY+m.ascent }] : [],
      fontSize,barWidth,thickness,textWidth,textHeight,gap });
  } else if (bar.visible && !tooWide) warnings.push(settings.calibration ? 'スケールバーの長さを入力してください。' : '未校正：スケールバーは表示されません。');
  for (const [labelIndex, label] of panelLabels(settings).entries()) if (label.visible) {
    const [main, supplemental] = panelParts(label, includeLabel), fontSize = label.fontUnit === 'pt' && pixelsPerPoint !== undefined ? label.fontPt * pixelsPerPoint : pixels(short, label.fontPercent);
    const mainLayout=textRuns(context,labelSource(main,label),fontSize,label),sub=textRuns(context,labelSource(supplemental,label),fontSize,label);
    const labelWidth=main?Math.max(mainLayout.width,mainLayout.advance):0,subWidth=supplemental?Math.max(sub.width,sub.advance):0;
    const gap=main&&supplemental?metrics(context,' ',fontSize,label).advance:0;
    const contentHeight=Math.ceil(Math.max(main?mainLayout.height:0,supplemental?sub.height:0,fontSize));
    const paddingX=label.background?Math.max(2,pyRound(fontSize*.3)):0,paddingY=label.background?Math.max(2,pyRound(fontSize*.22)):0;
    const boxWidth=Math.max(1,labelWidth+gap+subWidth+paddingX*2),boxHeight=Math.max(1,contentHeight+paddingY*2);
    const outsideGap=Math.max(1,pyRound(3*short/1000));
    const band=label.anchor.startsWith('outside-top')?'top':label.anchor.startsWith('outside-bottom')?'bottom':null;
    const x=alignX(label.anchor,width,boxWidth),y=band==='top'?0:band==='bottom'?imageHeight+outsideGap:label.anchor.startsWith('bottom')?Math.max(0,imageHeight-boxHeight):0;
    const runs=[];
    if(main)runs.push(...mainLayout.runs.map(run=>({...run,x:run.x+paddingX-mainLayout.left,y:run.y+paddingY+(contentHeight-mainLayout.height)/2-mainLayout.top})));
    if(supplemental)runs.push(...sub.runs.map(run=>({...run,x:run.x+paddingX+labelWidth+gap-sub.left,y:run.y+paddingY+(contentHeight-sub.height)/2-sub.top})));
    boxes.push({kind:'panelLabel',labelIndex,anchor:label.anchor,style:label,x,y,width:boxWidth,height:boxHeight,band,bandHeight:band?boxHeight+outsideGap:0,backgroundRect:label.background?rect(0,0,boxWidth,boxHeight):null,runs,fontSize,subSize:fontSize,labelWidth,gap,pad:paddingX,main,supplemental});
  }
  // Outside labels that overlap horizontally receive separate rows.
  for (const [index, box] of boxes.entries()) {
    box.bandOffset = box.band && box.kind === 'panelLabel' && box.labelIndex > 0 ? Math.max(0, ...boxes.slice(0,index).filter(other => other.band === box.band && other.x < box.x + box.width && box.x < other.x + other.width).map(other => other.bandOffset + other.bandHeight)) : 0;
  }
  const top=Math.max(0,...boxes.filter(b=>b.band==='top').map(b=>b.bandOffset+b.bandHeight)), bottom=Math.max(0,...boxes.filter(b=>b.band==='bottom').map(b=>b.bandOffset+b.bandHeight));
  const fills=[];
  for(const box of boxes) {
    const shift=box.band==='top'?0:top;
    box.area=box.band ? rect(0,(box.band==='top'?0:top+imageHeight)+box.bandOffset,width,box.bandHeight) : rect(0,top,width,imageHeight);
    box.y+=shift+box.bandOffset;
    if(box.style.position) { box.x=clamp(box.style.position.x*scale,box.area.x,Math.max(box.area.x,width-box.width)); box.y=clamp(box.style.position.y*scale+shift,box.area.y,Math.max(box.area.y,box.area.y+box.area.height-box.height)); }
    if(box.band && !box.style.outsideTransparent) fills.push({...box.area,color:box.style.outsideColor});
  }
  return extendMapPlan({width,height:imageHeight+top+bottom,top,bottom,crop:{...crop},imageHeight,coordinateScale:scale,barFontSize,annotations:boxes,fills,warnings},settings.mapColorbar,context);
}

export function paint(context, source, plan, settings, {scale=1,annotations=true,panelText=true,image=true,annotationShapes=true,onlyAnnotationKind=null,onlyLabelIndex=null}={}) {
  context.save();context.scale(scale,scale);context.clearRect(0,0,plan.width,plan.height);
  if(image) for(const fill of plan.fills||[]) {context.fillStyle=fill.color;context.fillRect(fill.x,fill.y,fill.width,fill.height);}
  context.imageSmoothingEnabled=settings.output.resampling==='smooth';context.imageSmoothingQuality='high';
  const c=plan.crop;if(image&&!plan.colorbarOnly) context.drawImage(source,c.x,c.y,c.width,c.height,plan.left??0,plan.top,plan.imageWidth??plan.width,plan.imageHeight??c.height);
  if(annotations) for(const box of plan.annotations) {
    if(onlyAnnotationKind&&box.kind!==onlyAnnotationKind)continue;
    if(onlyLabelIndex!==null&&box.labelIndex!==onlyLabelIndex)continue;
    const s=box.style,bg=box.backgroundRect;
    context.save();context.translate(pyRound(box.x),pyRound(box.y));
    if(annotationShapes&&bg) {context.fillStyle=s.backgroundColor;context.globalAlpha=Math.round(s.opacity*255)/255;context.fillRect(bg.x,bg.y,bg.width,bg.height);context.globalAlpha=1;}
    if(annotationShapes&&box.barRect) {const r=box.barRect;context.fillStyle=s.color;context.fillRect(r.x,r.y,r.width,r.height);}
    if(box.kind!=='panelLabel'||panelText) {
      context.fillStyle=box.kind==='scaleBar'?s.textColor:s.color;context.textAlign='left';context.textBaseline='alphabetic';
      for(const run of box.runs) {if(run.rich){paintRichText(context,run.rich,run.x,run.y);continue;}context.font=`${run.italic?'italic ':''}${run.bold?'bold ':''}${run.size}px ${run.fontFamily||'Arial'}, sans-serif`;context.fillText(run.text,run.x,run.y);if(run.underline&&run.text)context.fillRect(run.x,run.y+run.size*.12,context.measureText(run.text).width,Math.max(.5,run.size/16));}
    }
    context.restore();
  }
  if(annotations&&(!onlyAnnotationKind||onlyAnnotationKind==='measurement'))paintMeasurements(context,plan);
  if(annotations&&(!onlyAnnotationKind||onlyAnnotationKind==='mapColorbar'))paintMapColorbar(context,plan);
  context.restore();
}
export function renderCanvas(source,settings,options={}) {
  const canvas=document.createElement('canvas'),plan=buildPlan(settings,canvas.getContext('2d'),true,settings.output.scale,options.includeLabel??true,options),metrics=outputMetrics(plan,settings.output);
  canvas.width=metrics.width;canvas.height=metrics.height;paint(canvas.getContext('2d'),source,plan,settings,options);
  return {canvas,plan,metrics};
}
export function renderRaster(source,settings,options={}) {
  const canvas=document.createElement('canvas'),plan=buildPlan(settings,canvas.getContext('2d'),true,settings.output.scale),metrics=rasterMetrics(plan,settings.output);
  canvas.width=metrics.width;canvas.height=metrics.height;
  const context=canvas.getContext('2d');
  // Draw the source once and rasterize text and bars at the final resolution.
  // Keep the preview's geometry; never enlarge already rasterized annotations.
  context.scale(metrics.width/plan.width,metrics.height/plan.height);
  paint(context,source,plan,settings,options);
  return {canvas,plan,metrics};
}
const escape=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
export function renderSvg(source,settings,options={}) {
  const {canvas,plan,metrics}=renderCanvas(source,settings,{annotations:false,...options});
  const base=canvas.toDataURL('image/png');canvas.width=canvas.height=0;
  const studio=options.forStudio===true?studioSvgSize(plan,settings.output.studioSize):null;
  const elements=[`<image width="${metrics.width}" height="${metrics.height}" href="${base}"/>`];
  for(const box of plan.annotations) {
    const s=box.style,shapes=[],r=box.backgroundRect,b=box.barRect;
    if(r) shapes.push(`<rect x="${r.x}" y="${r.y}" width="${r.width}" height="${r.height}" fill="${s.backgroundColor}" opacity="${Math.round(s.opacity*255)/255}"/>`);
    if(b) shapes.push(`<rect x="${b.x}" y="${b.y}" width="${b.width}" height="${b.height}" fill="${s.color}"/>`);
    if(box.kind!=='panelLabel'||options.panelText!==false) for(const run of box.runs) {const color=box.kind==='scaleBar'?s.textColor:s.color;shapes.push(run.rich?richTextSvg(run.rich,run.x,run.y,color):`<text x="${run.x}" y="${run.y}" font-family="${escape(run.fontFamily||'Arial')}" font-weight="${run.bold?'700':'400'}" font-style="${run.italic?'italic':'normal'}" text-decoration="${run.underline?'underline':'none'}" font-size="${run.size}" fill="${color}">${escape(run.text)}</text>`);}
    const marker=studio&&box.kind==='panelLabel'?' data-mifito-panel-label="1"':'';
    elements.push(`<g${marker} transform="translate(${pyRound(box.x)} ${pyRound(box.y)})" font-family="Arial, sans-serif" font-weight="400">${shapes.join('')}</g>`);
  }
  elements.push(measurementsSvg(plan));
  elements.push(mapColorbarSvg(plan));
  const labelMarkup=studio&&plan.annotations.some(box=>box.kind==='panelLabel')?' data-mifito-panel-labels="1"':'';
  const fontMarkup=studio&&['Liberation Sans','Noto Sans JP'].includes(settings.scaleBar.fontFamily)?` data-mifito-studio-font="${settings.scaleBar.fontFamily}"`:'';
  const dimensions=studio?`width="${studio.widthMm}mm" height="${studio.heightMm}mm" data-mifito-body-width-mm="${studio.bodyWidthMm}" data-mifito-body-height-mm="${studio.bodyHeightMm}"${labelMarkup}${fontMarkup}`:`width="${metrics.widthCm}cm" height="${metrics.heightCm}cm"`;
  const physicalMetrics=studio?{...metrics,widthCm:studio.widthMm/10,heightCm:studio.heightMm/10,dpi:metrics.width/studio.widthMm*25.4}:metrics;
  return {markup:`<svg xmlns="http://www.w3.org/2000/svg" ${dimensions} viewBox="0 0 ${metrics.width} ${metrics.height}">${elements.join('')}</svg>`,metrics:physicalMetrics};
}
