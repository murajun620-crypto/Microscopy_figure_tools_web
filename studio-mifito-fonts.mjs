import {readProject,packProject} from './project.js?v=studio-font-size-1';
import {identifyManifest} from './mifito-sync.mjs?v=79b671978f24';
import {validateSettings} from './core.js?v=studio-font-size-1';
import {decodeImage,releaseImage} from './io.js?v=studio-font-size-1';
import {exportImage} from './export.js?v=studio-font-size-1';

export function setMiFiToImageFont(settings,family,fontSize=null){
 if(!['Arial','Liberation Sans','Noto Sans JP'].includes(family))throw Error('共通フォントを選んでください。');
 const result=structuredClone(settings);
 const labels=[result.panelLabel,...result.additionalPanelLabels];
 for(const element of [result.scaleBar,result.mapColorbar,...labels,...result.annotations])element.fontFamily=family;
 if(fontSize!==null){
  result.scaleBar.fontPt=fontSize;
  for(const label of labels){label.fontUnit='pt';label.fontPt=fontSize;}
  for(const annotation of result.annotations)if(['text','distance','diameter'].includes(annotation.type))annotation.fontPt=fontSize;
 }
 return result;
}

export async function rebindStudioMiFiToProject(blob,{projectId}){
 const {images,ui,activeIndex}=await readProject(blob);
 const files=images.map(image=>image.blob),records=images.map(({blob,...image})=>image);
 return packProject({application:'MiFiTo',version:1,activeIndex,ui:{...ui,figureStudioProjectId:projectId,sourceFileLink:null},images:records},files);
}

export async function renderStudioMiFiToFonts({project,family,fontSize=null,imageIds}){
 const {images,ui,activeIndex}=await readProject(project),projectId=ui.figureStudioProjectId;
 const files=images.map(image=>image.blob);
 const records=images.map(({blob,...image})=>({...image,settings:validateSettings(setMiFiToImageFont(image.settings,family,fontSize),image.width,image.height)}));
 const manifest={application:'MiFiTo',version:1,activeIndex,ui:{...ui,studioFontRevision:crypto.randomUUID()},images:records};
 const identity=await identifyManifest(manifest),rendered=[];
 const wanted=new Set(imageIds.length?imageIds.map(id=>id||identity.activeImageId):[identity.activeImageId]);
 for(const [index,descriptor] of identity.images.entries()){
  if(!wanted.delete(descriptor.imageId))continue;
  const record=records[index],file=new File([files[index]],record.name,{type:record.type,lastModified:record.lastModified});
  const decoded=await decodeImage(file,record);
  try{rendered.push({...descriptor,preview:await exportImage(decoded.source,records[index].settings,'svg',{forStudio:true})});}
  finally{releaseImage(decoded.source);}
 }
 if(wanted.size)throw Error('Studioで関連付けている画像が見つかりません。');
 const toProject=({projectId:id=projectId,sourceFileLink=null}={})=>packProject({...manifest,ui:{...manifest.ui,figureStudioProjectId:id,sourceFileLink}},files);
 const signature=JSON.stringify(identity.images.map(image=>[image.imageId,image.fingerprint]));
 return {projectId,previousProjectId:projectId,activeImageId:identity.activeImageId,images:rendered,toProject,link:ui.sourceFileLink,signature};
}
