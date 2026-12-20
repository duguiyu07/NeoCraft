import {
  CubismFramework,
  CubismMatrix44,
  CubismRenderer_WebGL,
  CubismShaderManager_WebGL,
  CubismUserModel,
  LogLevel,
} from '@/vendor/cubism-framework.mjs';

const modelRoot='/guide/model/';
const shaderRoot='/guide/shaders/';

async function asset(file,signal){
  const response=await fetch(modelRoot+file,{signal});
  if(!response.ok)throw new Error('Model asset could not load: '+file);
  return response;
}

async function textureImage(file,signal){
  const image=new Image();
  image.src=modelRoot+file;
  await image.decode();
  signal.throwIfAborted();
  return image;
}

class Zundamon extends CubismUserModel{
  motions={};
  smile=null;
  elapsed=0;

  loadActions(wave,point,laugh,think,surprise,smile){
    this.motions.wave=this.loadMotion(wave,wave.byteLength,'wave');
    this.motions.point=this.loadMotion(point,point.byteLength,'point');
    this.motions.laugh=this.loadMotion(laugh,laugh.byteLength,'laugh');
    this.motions.think=this.loadMotion(think,think.byteLength,'think');
    this.motions.surprise=this.loadMotion(surprise,surprise.byteLength,'surprise');
    this.smile=this.loadExpression(smile,smile.byteLength,'smile');
    for(const motion of Object.values(this.motions)){
      // The supplied model has empty EyeBlink and LipSync groups.
      motion.setEffectIds([],[]);
      motion.setLoop(false);
    }
  }

  play(cue){
    this._motionManager.stopAllMotions();
    this._expressionManager.stopAllMotions();
    const motion=this.motions[cue];
    if(motion)this._motionManager.startMotionPriority(motion,false,2);
    if(cue==='smile')this._expressionManager.startMotion(this.smile,false);
  }

  tick(delta){
    const model=this.getModel();
    model.loadParameters();
    const moving=this._motionManager.updateMotion(model,delta);
    this._expressionManager.updateMotion(model,delta);
    this.elapsed+=delta;
    if(!moving){
      const ids=CubismFramework.getIdManager();
      const blink=Math.max(0,1-Math.abs(this.elapsed%4.7-4.35)/.13);
      model.multiplyParameterValueById(ids.getId('ParamEyeLOpen'),1-.95*blink);
      model.multiplyParameterValueById(ids.getId('ParamEyeROpen'),1-.95*blink);
      model.setParameterValueById(ids.getId('ParamBreath'),.35+.24*Math.sin(this.elapsed*2));
    }
    this._physics?.evaluate(model,delta);
    model.update();
  }

  release(){
    super.release();
    this.motions.wave?.release();
    this.motions.point?.release();
    this.motions.laugh?.release();
    this.motions.think?.release();
    this.motions.surprise?.release();
    this.smile?.release();
  }
}

function modelBounds(model){
  let left=Infinity,right=-Infinity,bottom=Infinity,top=-Infinity;
  for(let index=0;index<model.getDrawableCount();index++){
    if(!model.getDrawableDynamicFlagIsVisible(index)||model.getDrawableOpacity(index)<=.01)continue;
    const vertices=model.getDrawableVertices(index);
    for(let i=0;i<vertices.length;i+=2){
      left=Math.min(left,vertices[i]);
      right=Math.max(right,vertices[i]);
      bottom=Math.min(bottom,vertices[i+1]);
      top=Math.max(top,vertices[i+1]);
    }
  }
  if(!(right>left&&top>bottom))throw new Error('Model has no visible meshes');
  return {left,right,bottom,top};
}

function stanceCenter(model,neutral){
  const footLine=neutral.bottom+(neutral.top-neutral.bottom)*.05;
  let left=Infinity,right=-Infinity;
  for(let index=0;index<model.getDrawableCount();index++){
    if(!model.getDrawableDynamicFlagIsVisible(index)||model.getDrawableOpacity(index)<=.01)continue;
    const vertices=model.getDrawableVertices(index);
    for(let i=0;i<vertices.length;i+=2){
      if(vertices[i+1]>footLine)continue;
      left=Math.min(left,vertices[i]);
      right=Math.max(right,vertices[i]);
    }
  }
  return Number.isFinite(left)?(left+right)/2:(neutral.left+neutral.right)/2;
}

function fitMotionBounds(actor){
  const model=actor.getModel();
  model.update();
  const neutral=modelBounds(model);
  const bounds={...neutral,neutral,stance:stanceCenter(model,neutral)};
  for(const cue of ['wave','point','laugh','think','surprise','smile']){
    actor.play(cue);
    const duration=actor.motions[cue]?.getDuration()??.6;
    for(let time=0;time<=duration;time+=.14){
      actor.tick(.14);
      const pose=modelBounds(model);
      bounds.left=Math.min(bounds.left,pose.left);
      bounds.right=Math.max(bounds.right,pose.right);
      bounds.bottom=Math.min(bounds.bottom,pose.bottom);
      bounds.top=Math.max(bounds.top,pose.top);
    }
  }
  actor.play('idle');
  actor.elapsed=0;
  actor.tick(0);
  return bounds;
}

async function waitForShaders(gl,signal){
  const shader=CubismShaderManager_WebGL.getInstance().getShader(gl);
  const deadline=performance.now()+8000;
  while(!shader._isShaderLoaded&&shader._isShaderLoading&&performance.now()<deadline){
    signal.throwIfAborted();
    await new Promise(resolve=>setTimeout(resolve,32));
  }
  signal.throwIfAborted();
  if(!shader._isShaderLoaded)throw new Error('Cubism shaders could not load');
}

/**
 * @param {HTMLCanvasElement} canvas
 * @param {WebGL2RenderingContext} gl
 * @param {AbortSignal} signal
 * @param {() => void} onFailure
 */
export async function createGuideModel(canvas,gl,signal,onFailure){
  const manifest=await (await asset('zundamon.model3.json',signal)).json();
  const files=manifest.FileReferences;
  const bytes=file=>asset(file,signal).then(response=>response.arrayBuffer());
  const [moc,physics,wave,point,laugh,think,surprise,smile,image]=await Promise.all([
    bytes(files.Moc),bytes(files.Physics),
    bytes('motions/mtnBody_wave.motion3.json'),
    bytes('motions/mtnBody_point.motion3.json'),
    bytes('motions/mtnBody_laugh.motion3.json'),
    bytes('motions/mtnBody_think.motion3.json'),
    bytes('motions/mtnFace_surprise.motion3.json'),
    bytes('expressions/exp_smile.exp3.json'),
    textureImage(files.Textures[0],signal),
  ]);
  signal.throwIfAborted();
  if(!CubismFramework.isStarted()){
    CubismFramework.startUp({loggingLevel:LogLevel.LogLevel_Off});
    CubismFramework.initialize();
  }

  const model=new Zundamon();
  let texture=null;
  let observer;
  let viewport;
  let frame=0;
  let previousTime=0;
  let visible=true;
  let disposed=false;
  let redraw=true;

  function dispose(){
    if(disposed)return;
    disposed=true;
    cancelAnimationFrame(frame);
    observer?.disconnect();
    viewport?.disconnect();
    document.removeEventListener('visibilitychange',schedule);
    canvas.removeEventListener('webglcontextlost',fail);
    model.release();
    if(texture)gl.deleteTexture(texture);
    CubismRenderer_WebGL.doStaticRelease();
  }
  function fail(event){
    event?.preventDefault();
    dispose();
    onFailure();
  }
  function schedule(){
    if(!frame&&!disposed&&visible&&!document.hidden)frame=requestAnimationFrame(draw);
  }

  let renderer;
  let bounds;
  const projection=new CubismMatrix44();

  function resize(){
    const ratio=Math.min(window.devicePixelRatio,1.65);
    const width=Math.max(1,Math.round(canvas.clientWidth*ratio));
    const height=Math.max(1,Math.round(canvas.clientHeight*ratio));
    if(canvas.width!==width||canvas.height!==height){
      canvas.width=width;
      canvas.height=height;
      model.setRenderTargetSize(width,height);
    }
    const aspect=width/height;
    const {left,right,bottom,top,neutral,stance}=bounds;
    const closeUp=getComputedStyle(canvas).getPropertyValue('--guide-model-close-up').trim()==='1';
    const bodyHeight=top-bottom;
    const neutralWidth=neutral.right-neutral.left;
    const fit=closeUp
      ?Math.min(2.45*aspect/neutralWidth,1.89/(bodyHeight*.56))
      :Math.min(1.86*aspect/(right-left),1.89/bodyHeight);
    const center=closeUp?neutral.left+neutralWidth*.43:(left+right)/2;
    projection.loadIdentity();
    projection.scale(fit/aspect,fit);
    const verticalPosition=closeUp ? .92-top*fit : -.965-bottom*fit;
    projection.translate(-center*fit/aspect,verticalPosition);
    const style=canvas.parentElement?.style;
    style?.setProperty('--guide-shadow-center',((stance-center)*fit/aspect+1)*50+'%');
    style?.setProperty('--guide-shadow-floor',(verticalPosition+neutral.bottom*fit+1)*50+'%');
    style?.setProperty('--guide-face-top',(1-verticalPosition-neutral.top*fit)*50+'%');
    redraw=true;
    schedule();
  }
  function paint(delta){
    model.tick(delta);
    renderer.setMvpMatrix(projection);
    renderer.setRenderState(null,[0,0,canvas.width,canvas.height]);
    gl.clearColor(0,0,0,0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    renderer.drawModel(shaderRoot);
  }
  function draw(time){
    frame=0;
    if(!visible||document.hidden)return;
    if(redraw||time-previousTime>=31){
      try{
        paint(Math.min(.05,(time-previousTime)/1000));
      }catch(error){
        console.warn('俊达萌 Live2D 绘制失败',error);
        fail();
        return;
      }
      redraw=false;
      previousTime=time;
    }
    schedule();
  }

  try{
    model.loadModel(moc,true);
    if(!model.getModel())throw new Error('Cubism model could not load');
    model.loadActions(wave,point,laugh,think,surprise,smile);
    bounds=fitMotionBounds(model);
    model.loadPhysics(physics,physics.byteLength);
    model.createRenderer(canvas.width,canvas.height);
    renderer=model.getRenderer();
    renderer.startUp(gl);
    renderer.setIsPremultipliedAlpha(true);

    texture=gl.createTexture();
    if(!texture)throw new Error('Cubism texture could not be created');
    gl.bindTexture(gl.TEXTURE_2D,texture);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,true);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,image);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
    gl.generateMipmap(gl.TEXTURE_2D);
    renderer.bindTexture(0,texture);
    renderer.loadShaders(shaderRoot);
    await waitForShaders(gl,signal);
    resize();
    paint(0);

    observer=new ResizeObserver(resize);
    observer.observe(canvas);
    viewport=new IntersectionObserver(entries=>{
      visible=entries[0]?.isIntersecting??true;
      schedule();
    });
    viewport.observe(canvas);
    document.addEventListener('visibilitychange',schedule);
    canvas.addEventListener('webglcontextlost',fail);

    return {
      /** @param {'idle'|'smile'|'point'|'wave'|'laugh'|'think'|'surprise'} cue */
      play(cue){
        if(disposed)return;
        model.play(cue);
        canvas.dataset.motion=cue;
      },
      dispose,
    };
  }catch(error){
    dispose();
    throw error;
  }
}
