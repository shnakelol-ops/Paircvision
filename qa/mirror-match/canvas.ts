// Test-only text instrumentation, not a visual rendering or a production patch.
// Records every fillText with its translated position. A missing canvas
// operation throws: there is no permissive catch-all that could mask defects.
import { vi } from "vitest";
export type Text = { t: string; x: number; y: number };
export const pages: Text[][] = [];
class Context {
  texts: Text[] = [];
  fillStyle="";strokeStyle="";font="";lineWidth=1;textBaseline="";textAlign="";globalAlpha=1;
  lineCap="";lineJoin="";shadowColor="";shadowBlur=0;shadowOffsetX=0;shadowOffsetY=0;globalCompositeOperation="";
  letterSpacing="";direction="";filter="";lineDashOffset=0;miterLimit=10;imageSmoothingEnabled=true;imageSmoothingQuality="";
  private tx=0; private ty=0; private stack:[number,number][]=[];
  save(){this.stack.push([this.tx,this.ty]);} restore(){const s=this.stack.pop(); if(s)[this.tx,this.ty]=s;}
  translate(x:number,y:number){this.tx+=x;this.ty+=y;}
  fillRect(){}strokeRect(){}stroke(){}beginPath(){}moveTo(){}lineTo(){}arc(){}arcTo(){}ellipse(){}
  quadraticCurveTo(){}bezierCurveTo(){}closePath(){}fill(){}setLineDash(){}clip(){}rect(){}roundRect(){}
  drawImage(){}rotate(){}scale(){}setTransform(){}resetTransform(){}clearRect(){}strokeText(){}
  fillText(t:unknown,x:number,y:number){this.texts.push({t:String(t),x:x+this.tx,y:y+this.ty});}
  measureText(t:string){return {width:String(t).length*8,actualBoundingBoxAscent:8,actualBoundingBoxDescent:2};}
  createLinearGradient(){return{addColorStop(){}};}
  createRadialGradient(){return{addColorStop(){}};}
  createPattern(){return null;}
}
class Canvas {
  width=1920;height=1080;ctx=new Context();
  getContext(){return this.ctx;}
  toDataURL(){pages.push(this.ctx.texts);return "data:image/jpeg;base64,AAAA";}
  toBlob(cb:(b:Blob)=>void){pages.push(this.ctx.texts);cb(new Blob(["x"],{type:"image/png"}));}
}
export function installCanvas(){
  vi.stubGlobal("document",{createElement:(tag:string)=>{if(tag!=="canvas")throw Error(`Unexpected element ${tag}`);return new Canvas();}});
  vi.stubGlobal("Path2D",class{addPath(){}moveTo(){}lineTo(){}arc(){}rect(){}closePath(){}ellipse(){}quadraticCurveTo(){}bezierCurveTo(){}});
}
export function readItems(canvas:HTMLCanvasElement):Text[]{return (canvas as unknown as Canvas).ctx.texts;}
export function readTexts(canvas:HTMLCanvasElement):string[]{return readItems(canvas).map(x=>x.t);}
export function valueAfter(texts:string[],label:string):string{
  const i=texts.indexOf(label);
  if(i<0||i+1>=texts.length)throw Error(`Renderer label missing: ${label}`);
  return texts[i+1];
}
