// Offline projection of already-authorized CDP replies. No transport or browser commands.
const ROLES = new Set(['browser','renderer','GPU','gpu-process','utility','other','worker','zygote']);
const FEATURES = new Set(['2d_canvas','gpu_compositing','webgl','webgl2','webgpu',
  'video_decode','video_encode','rasterization','opengl','vulkan','multiple_raster_threads']);
const STATES = new Set(['enabled','enabled_on','enabled_force','enabled_readback',
  'disabled','disabled_off','disabled_software','unavailable','unavailable_off',
  'unavailable_software','software','software_implementation']);
const obj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const result = (status,data={})=>({status,...data,scope:'offline-cdp-reply-projection',
  transportAuthorized:false,visibilityVerified:false,executionAuthorized:false});
function payload(reply) {
  if (!obj(reply) || reply.error != null || !obj(reply.result)) return null;
  return reply.result;
}
export function projectProcessInfo(reply) {
  const p=payload(reply);
  if(!p || !Array.isArray(p.processInfo))return result('unavailable');
  const byRole=Object.create(null);
  let omitted=0,accepted=0;
  for(const item of p.processInfo.slice(0,512)){
    if(!obj(item)||!Number.isFinite(item.cpuTime)||item.cpuTime<0){omitted++;continue;}
    const role=ROLES.has(item.type)?item.type:'other';
    const group=byRole[role]??={count:0,cumulativeCpuSeconds:0};
    if(!Number.isFinite(group.cumulativeCpuSeconds+item.cpuTime)){omitted++;continue;}
    group.count++;group.cumulativeCpuSeconds+=item.cpuTime;accepted++;
  }
  omitted+=Math.max(0,p.processInfo.length-512);
  return result(omitted?'partial':accepted?'complete':'no_data',{accepted,omitted,byRole});
}
export function projectGpuInfo(reply) {
  const p=payload(reply),g=p?.gpu;
  if(!obj(g)||!Array.isArray(g.devices)||!obj(g.featureStatus))return result('unavailable');
  const features={};let unknown=0;
  for(const key of FEATURES){
    if(!Object.hasOwn(g.featureStatus,key))continue;
    const v=g.featureStatus[key];
    if(STATES.has(v))features[key]=v;else unknown++;
  }
  const count=g.devices.slice(0,32).filter(obj).length;
  const omitted=g.devices.length-count;
  return result(unknown||omitted?'partial':count||Object.keys(features).length?'complete':'no_data',
    {deviceCount:count,omittedDevices:omitted,features,unknownFeatureStates:unknown,
      gpuUtilizationVerified:false});
}
