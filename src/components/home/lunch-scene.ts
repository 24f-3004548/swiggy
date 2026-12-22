import * as T from "three";

// A steamed dumpling and a little orange share a lunch tray.
export function mountLunch(canvas: HTMLCanvasElement) {
  const context = canvas.getContext("webgl2", { alpha: true, antialias: true });
  if (!context) return;
  const renderer = new T.WebGLRenderer({ canvas, context, alpha: true, antialias: true });
  const scene = new T.Scene();
  const camera = new T.OrthographicCamera(-3.6, 3.6, 1.8, -1.8, 0.1, 30);
  camera.position.set(0, 1.8, 10);
  camera.lookAt(0, 0, 0);
  const sun = new T.DirectionalLight(0xfff3db, 2.3);
  sun.position.set(-4, 6, 4);
  scene.add(sun, new T.HemisphereLight(0xffffff, 0xffbd96, 1.7));
  const sphere = new T.SphereGeometry(1, 32, 22);
  const materials = new Map<number,T.MeshStandardMaterial>();
  function part(parent: T.Object3D, color: number, x: number, y: number, z: number,
    w: number, h: number, d: number, shape: T.BufferGeometry = sphere) {
    if (!materials.has(color)) materials.set(color,new T.MeshStandardMaterial({color, roughness: 0.68}));
    const mesh = new T.Mesh(shape, materials.get(color)!);
    mesh.position.set(x,y,z);
    mesh.scale.set(w,h,d);
    parent.add(mesh);
    return mesh;
  }
  const cream = 0xffe5b8, orange = 0xff741a, ink = 0x281919;
  part(scene,0xd65724,0,-1.27,0,3.05,0.19,1.68);
  part(scene,0xffb852,0,-1.19,0,2.96,0.16,1.62);
  function friend(x: number, color: number) {
    const group = new T.Group();
    group.position.x = x;
    scene.add(group);
    const momo = color === cream;
    part(group,color,0,0,0,1,momo ? .85 : 1,.95);
    for (const side of [-1,1]) {
      part(group,ink,side*.34,.12,.91,.074,.135,.07);
      part(group,0xffffff,side*.34-.018,.17,.972,.021,.028,.018);
      part(group,0xff8668,side*.55,-.055,.795,.135,.07,.05);
      part(group,ink,side*.42,-.9,.24,.24,.16,.31);
      part(group,color,side*.96,-.15,.22,.18,.33,.2).rotation.z = side*.6;
    }
    const smile = new T.TorusGeometry(.14,.03,8,24,Math.PI);
    part(group,ink,0,.02,.957,1,.8,1,smile).rotation.z = Math.PI;
    return group;
  }
  const momo = friend(-1.16,cream);
  for(let i=0;i<10;i++){
    const pleat = new T.Group();
    pleat.rotation.y=i*Math.PI/5;
    part(pleat,cream,0,.65,.34,.19,.56,.23).rotation.x=-.68;
    momo.add(pleat);
  }
  const citrus = friend(1.12,orange);
  part(citrus,0x6eae51,.18,1.1,0,.44,.14,.2).rotation.z=.47;
  part(citrus,0xa6cd64,-.19,1.06,0,.27,.1,.14).rotation.z=-.4;
  for (const side of [-1,1]) {
    const star = new T.Group();
    star.position.set(side*2.77,.8*side+.24,0);
    for(let i=0;i<3;i++) part(star,0xffbf59,0,0,0,.046,.23,.05).rotation.z=i*Math.PI/3;
    scene.add(star);
    part(scene,0xffeed3,side*2.53,1.2,0,.08,.08,.08);
  }
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  let frame = 0;
  let visible = false;
  function draw(time: number) {
    const t = reduced.matches ? 0 : time/1000;
    for (const [i,group] of [momo,citrus].entries()) {
      const phase = t*2.6+i*Math.PI;
      group.rotation.z = .08*Math.sin(phase);
      group.rotation.y = i ? -.23 : .23;
      group.position.y = .1*Math.max(0, Math.sin(phase))**2;
    }
    renderer.render(scene,camera);
    canvas.dataset.ready = "true";
    if (!reduced.matches && visible) frame=requestAnimationFrame(draw);
  }
  function refresh() {
    cancelAnimationFrame(frame);
    if (visible) draw(performance.now());
  }
  const observer = new IntersectionObserver(([entry]) => { visible=entry.isIntersecting; refresh(); });
  observer.observe(canvas);
  reduced.addEventListener("change",refresh);
  return () => {
    cancelAnimationFrame(frame);
    observer.disconnect();
    reduced.removeEventListener("change",refresh);
    scene.traverse(obj => { if (obj instanceof T.Mesh) obj.geometry.dispose(); });
    materials.forEach(material=>material.dispose());
    renderer.dispose();
    delete canvas.dataset.ready;
  };
}
