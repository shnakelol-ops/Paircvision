// Test-only text instrumentation, not a visual rendering or a production patch.
// A missing canvas operation throws; no permissive catch-all that could mask defects.
import { vi } from "vitest";
class Context {
  texts:string[]=[];
  fillStyle="";strokeStyle="";font="";lineWidth=1;textBaseline="";textAlign="";globalAlpha=1;
  save(){}restore(){}fillRect(){}strokeRect(){}stroke(){}beginPath(){}moveTo(){}lineTo(){}arc(){}ellipse(){}
  quadraticCurveTo(){}bezierCurveTo(){}closePath(){}fill(){}setLineDash(){}clip(){}rect(){}roundRect(){}
  drawImage(){}translate(){}rotate(){}scale(){}setTransform(){}clearRect(){}
  fillText(t:string){this.texts.push(String(t));}
  measureText(t:string){return {width:String(t).length*8};}
  createLinearGradient(){return{addColorStop(){}};}
  createRadialGradient(){return{addColorStop(){}};}
}
class Canvas {width=1920;height=1080;ctx=new Context();getContext(){return this.ctx;}toDataURL(){return "data:image/jpeg;base64,AAAA";}}
export function installCanvas(){vi.stubGlobal("document",{createElement:(tag:string)=>{if(tag!=="canvas")throw Error(`Unexpected element ${tag}`);return new Canvas();}});vi.stubGlobal("Path2D",class{});}
export function readTexts(canvas:HTMLCanvasElement):string[]{return (canvas as unknown as Canvas).ctx.texts;}
export function valueAfter(texts:string[], label:string):string {
 const i=texts.indexOf(label);
 if(i<0||i+1>=texts.length)throw Error(`Renderer label missing: ${label}`);
 return texts[i+1];
}
