import sharp from 'sharp';
export async function normalize(file) {
  if(!file || !file.size || file.size>2*1024*1024 || !['image/jpeg','image/png'].includes(file.type))
    throw Error('invalid image');
  const input=sharp(new Uint8Array(await file.arrayBuffer()),{limitInputPixels:14000000,failOn:'warning'});
  const meta=await input.metadata();
  if('image/'+meta.format!==file.type || (meta.pages??1)!==1)throw Error('invalid image');
  const png=await input.rotate().resize(256,256,{fit:'cover',position:'centre'}).png({
    palette:true,colours:256,compressionLevel:9,
  }).toBuffer();
  if(png.byteLength>128*1024)throw Error('image too large');
  return png;
}
