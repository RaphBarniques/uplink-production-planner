// Shared validation for the API and portable backup restore.
export const emptyDeviceLibrary = () => ({version:1,templates:[],deleted:[]});
const str=(v,max=250)=>typeof v==="string"&&v.length>0&&v.length<=max;
const key=t=>t.id??t.deviceType;
export function validDeviceLibrary(d){
  return !!d&&d.version===1&&Array.isArray(d.templates)&&d.templates.length<=5000&&Array.isArray(d.deleted)&&d.deleted.length<=20000
    &&d.templates.every(t=>t&&str(key(t),120)&&str(t.label)&&str(t.deviceType,120)&&Array.isArray(t.ports)&&t.ports.length<=1000&&t.ports.every(p=>p&&typeof p==="object"&&typeof p.label==="string"&&str(p.signalType,120)&&["input","output","bidirectional"].includes(p.direction)))
    &&new Set(d.templates.map(key)).size===d.templates.length&&d.deleted.every(id=>str(id,120))&&new Set(d.deleted).size===d.deleted.length
    &&!d.templates.some(t=>d.deleted.includes(key(t)))
    &&(d.customTypes===undefined||(d.customTypes&&typeof d.customTypes==="object"&&["signals","connectors","deviceTypes"].every(k=>d.customTypes[k]===undefined||(Array.isArray(d.customTypes[k])&&d.customTypes[k].length<=5000&&d.customTypes[k].every(t=>t&&str(t.id,120)&&str(t.label))))));
}
