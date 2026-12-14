import { LIMITS, parseProject, parseSession, validateSize } from './core.js?v=studio-font-size-1';
import { SUPPORTED } from './io.js?v=studio-font-size-1';
import { restoreExportFormats } from './save-files.js?v=studio-font-size-1';

const key = name => name.normalize('NFC').toLowerCase();

// The path in a desktop sidecar is a hint, never permission to read a file.
// In particular output_image_path is the rendered figure, not its source.
function reference(data, sources) {
  const image = data?.image;
  const path = data?.application === 'microscopy-figure-tools-web'
    ? image?.name : image?.source_image_path ?? image?.path;
  const name = typeof path === 'string' && path.split(/[\\/]/).at(-1);
  if (!name || !SUPPORTED.test(name) || /[\x00-\x1f]/.test(name) || name.length > 255) {
    throw Error('元画像の情報がありません。MiFiToの設定JSONを選んでください。');
  }
  validateSize(image.width, image.height);
  const id = key(name), previous = sources.get(id);
  // Two different directories can contain equally sized files with the same name.
  const source = key(path.replaceAll('\\','/'));
  if (previous && (previous.source !== source || previous.width !== image.width || previous.height !== image.height)) {
    throw Error(name+' を指す設定の保存場所または画像サイズが異なります。元画像ごとに分けて開いてください。');
  }
  sources.set(id,{source,width:image.width,height:image.height});
  return {name, width:image.width, height:image.height};
}

export async function readSettingsFiles(files) {
  if (!files.length || files.length > LIMITS.files) throw Error('設定JSONは1〜100件選んでください。');
  const records = [], seen = new Set(), sources = new Map();
  for (const file of files) {
    if (file.size > 4000000) throw Error(file.name+' の設定JSONが大きすぎます。');
    let data;
    try { data = JSON.parse((await file.text()).replace(/^\uFEFF/, '')); }
    catch { throw Error(file.name+' を読み取れませんでした。JSON形式を確認してください。'); }
    if (data?.session_type === 'microscopy_batch') {
      if (files.length !== 1) throw Error('一覧の設定JSONは1件ずつ開いてください。');
      if (!Array.isArray(data.items) || data.items.length > LIMITS.files) throw Error('一覧の設定JSONが不正です。');
      if (!data.items.length) throw Error('一覧の設定JSONに画像がありません。');
      // A list can contain multiple edited versions of one source image.
      for (const row of data.items) {
        const image = reference(row?.project_data,sources);
        records.push(...parseSession({...data,items:[row]},[image]));
      }
      const formats = restoreExportFormats(data.output_formats ?? [data.output_format ?? '.png']);
      return {records, formats, duplicates:0};
    }
    const image = reference(data,sources);
    const settings = parseProject(data,image);
    // Consecutive desktop exports often differ only in their output path.
    const signature = JSON.stringify([image,settings]);
    if (!seen.has(signature)) {
      seen.add(signature);
      records.push({image,settings});
    }
  }
  return {records, duplicates:files.length - records.length};
}

export function matchSettingsImages(records, files, items, current) {
  const supplied = new Map(), missing = new Map(), used = new Set();
  const names = new Set(records.map(({image}) => key(image.name)));
  for (const file of files) {
    const id = key(file.name);
    if (!names.has(id)) throw Error(file.name+' は設定JSONの元画像と名前が一致しません。'+records.slice(0,3).map(r=>r.image.name).join('、')+' を確認してください。');
    if (supplied.has(id)) throw Error(file.name+' と同名の元画像が複数あります。1枚だけ選んでください。');
    supplied.set(id,file);
  }
  const targets = records.map(record => {
    const {name,width,height} = record.image, id = key(name);
    let file = supplied.get(id), item;
    if (!file) {
      const matches = items.filter(i => key(i.name) === id && i.width === width && i.height === height);
      if (matches.length > 1 && !(records.length === 1 && matches.includes(current))) {
        throw Error(name+' が複数あります。対象画像を選んで対応する設定JSONを1件ずつ開いてください。');
      }
      const existing = matches.length === 1 ? matches[0] : matches.find(i => i === current);
      if (existing) {
        file = existing.file;
        // A different setting for the same original gets its own editable row.
        if (!used.has(existing)) item = existing;
        used.add(existing);
      } else missing.set(id,record.image);
    }
    return {...record,file,item};
  });
  return {targets, missing:[...missing.values()]};
}

export function checkSettingsImages(targets, items) {
  const added = targets.filter(t => !t.item);
  if (added.some(t => !t.file)) throw Error('必要な元画像をすべて選んでください。');
  const bytes = [...items,...added].reduce((total,row) => total + row.file.size,0);
  if (items.length + added.length > LIMITS.files || bytes > LIMITS.batchBytes) {
    throw Error('画像は100枚、合計256 MB以内で開いてください。');
  }
}

export function checkSettingsSize(image, decoded) {
  if (decoded.width !== image.width || decoded.height !== image.height) {
    throw Error(image.name+' のサイズが一致しません。設定は '+image.width+' × '+image.height+' px、選択した画像は '+decoded.width+' × '+decoded.height+' px です。');
  }
}
