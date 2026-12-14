import CircuitEditor, { type CircuitDocumentChange, type CircuitReading } from "../circuit/CircuitEditor";
import { legacyTransientDiagnostic, makeCircuitDiagnostic, type CircuitDiagnostic } from "../circuit/diagnostic";
import { resistiveLoadReadings } from "../transient/circuit-adapter";
import { transientCircuitMode } from "../transient/circuit-mode";
import { analyzeLineCircuit, hasDistributedLineOverrides, isLineArchiveGraph, lineArchiveByteLimit, lineArchiveSize, matchesMountedOutputShort, projectEmbeddedLineGraph,
 readLineArchive, requiresV4, sameEmbeddedLineCircuit, sameNetwork, serializeLineCircuit } from "../transient/line-archive-document";
import { graphSwitchClosed, simulateGraphNetwork, type GraphNetwork, type GraphWaveRun } from "../transient/graph-network";
import {useUnsavedChanges} from "../engineering/useUnsavedChanges";
import { LoaderCircle, Pause, Play, Square } from "lucide-react";
import {useEffect,useMemo,useRef,useState} from "react";
import type {Language} from "../types";
import EngineeringPlot from "../engineering/EngineeringPlot";
import {engineeringAxis} from "../engineering/scale";
import {formatEngineeringNumber as n,formatEngineeringValue} from "../engineering/format";
import {localePath} from "../site-path";
import {at,branchVoltage,contactClosed,contactsOf,estimateNetwork,hasLineLoss,historyValue,DEFAULT_NETWORK,inputContact,findLoad,nodePort,selectedSectionRun,simulateNetwork,spatial,timeTrace,totalLength,validateNetwork,type Network,type WaveRun} from "../transient/network";
import {NumberEdit,type Layout} from "../transient/NetworkEditor";
import { parseCircuit, serializeCircuit } from "../circuit/document";
import { archivedPartId, detachedTemplate } from "../transient/circuit-archive";
import { liftLineReadings, type LineReading } from "../transient/line-readings";
import { useLineOperations } from "../transient/useLineOperations";
import NetworkInspector from "../transient/NetworkInspector";
import {networkError} from "../transient/network-copy";
import {loadReplacement,removeLoad,removeSection,sectionBoundaries,type DetachedPart,type Selection} from "../transient/network-edit";
import { downloadSvg } from "../engineering/exportSvg";
import { experimentRows, experimentTimeLabel, parseExperimentDuration } from "../transient/network-experiment";
import type { Ink } from "../engineering/handwriting";
import {lineInkLinkMatchesDrawing,linkMatches,sameInkTarget,type InkLink,type InkTarget} from "../transient/network-ink";
import { circuitDiagnosticText } from "./circuit-diagnostic-copy";
import "./TransmissionNetworkLab.css";
const initialCircuit = transientCircuitMode.createDefaultDocument();
const initialModel = transientCircuitMode.readModel(initialCircuit);
type Document = {model:Network; layout:Layout; detached:DetachedPart[]; ink?:Ink[]; inkLinks?:(InkLink|null)[]; empty?:boolean; circuit?:string; pointMounted?:boolean};
type LineRun = WaveRun | GraphWaveRun;
const isGraphRun = (run:LineRun):run is GraphWaveRun => "kind" in run.config;
const draftKey = "electrotutor-line-draft-v5";
function withoutSectionLayout(layout: Layout, id: string): Layout {
 const next = {...layout};
 for(const key of [id,"@x-"+id,"@rot-"+id,"@span-"+id])delete next[key];
 return next;
}
const legacyDraftKey = "electrotutor-line-draft";
type Limits={u:readonly[number,number];i:readonly[number,number]};
const limits=(run:LineRun):Limits=>({u:engineeringAxis(...run.rangeU,{includeZero:true,targetTicks:5}).domain,i:engineeringAxis(...run.rangeI,{includeZero:true,targetTicks:5}).domain});
const speeds=Array.from({length:10},(_,index)=>2**(index-4));
export default function TransmissionNetworkLab({language}:{language:Language}){
 const ru=language==="ru",[mounted,setMounted]=useState(false),[model,setModel]=useState<Network>(()=>structuredClone(initialModel)),[run,setRun]=useState<LineRun>(()=>simulateNetwork(initialModel)),[time,setTime]=useState(0),[speed,setSpeed]=useState(1),[running,setRunning]=useState(false),[probe,setProbe]=useState(750000),[mode,setMode]=useState<"recalculate"|"live">("recalculate"),[domains,setDomains]=useState<Limits>(()=>limits(simulateNetwork(initialModel))),[busy,setBusy]=useState(true),[error,setError]=useState(""),[waves,setWaves]=useState(true),[layout,setLayout]=useState<Layout>({}),[selection,setSelection]=useState<Selection|null>(null),[revision,setRevision]=useState(0);
 const [progress,setProgress]=useState(0),[retry,setRetry]=useState(0);
 const [durationDraft,setDurationDraft]=useState<string|null>(null),[timeZoom,setTimeZoom]=useState(1),[windowCenter,setWindowCenter]=useState(0);
 const [graphSection,setGraphSection]=useState("");
 const voltagePlot=useRef<HTMLDivElement>(null);
 const [empty,setEmpty]=useState(false);
 const [ink,setInk]=useState<Ink[]>([]);
 const [inkLinks,setInkLinks]=useState<(InkLink|null)[]>([]);
 const [detached,setDetached]=useState<DetachedPart[]>([]);
 const [actionError,setActionError]=useState("");
 const [actionDiagnostic,setActionDiagnostic]=useState<CircuitDiagnostic>();
 const [circuit,setCircuit]=useState<string>(initialCircuit);
 const [pointMounted,setPointMounted]=useState(false);
 const [electricalInput,setElectricalInput]=useState<{ circuit: string; detached: DetachedPart[] }>({ circuit: initialCircuit, detached: [] });
 const [diagnostic,setDiagnostic]=useState<CircuitDiagnostic>();
 const [locatedDiagnostic,setLocatedDiagnostic]=useState<CircuitDiagnostic>();
 const [editorSeed,setEditorSeed]=useState<string>(initialCircuit);
 const [editorRevision,setEditorRevision]=useState(0);
 const [savedDocument,setSavedDocument]=useState(JSON.stringify({model:initialModel,layout:{},detached:[],circuit:initialCircuit}));const restore=useRef(false),failedRestore=useRef(false);
 const reportDevices = !empty;
 const graphProjection = useMemo(() => {
  if (!pointMounted || empty) return undefined;
  try { return { model:projectEmbeddedLineGraph(electricalInput.circuit,model.durationS,electricalInput.detached) }; }
  catch (error) { return { diagnostic:legacyTransientDiagnostic(error,"editing") }; }
 },[pointMounted,empty,electricalInput,model.durationS]);
 const simulation: Network | GraphNetwork | undefined = pointMounted ? graphProjection?.model : model;
 const runDuration = isGraphRun(run) ? run.completedS : run.config.durationS;
 const observedTime = Math.min(time,runDuration);
 const worker=useRef<Worker|null>(null),request=useRef(0),preserve=useRef(false),timeRef=useRef(0),speedRef=useRef(1),past=useRef<Document[]>([]),future=useRef<Document[]>([]),file=useRef<HTMLInputElement>(null);
 useEffect(()=>{timeRef.current=time;},[time]);useEffect(()=>{speedRef.current=speed;},[speed]);
 useEffect(()=>{
  if(restore.current)return;
  restore.current=true;
  try{
   const data=[draftKey,"electrotutor-line-draft-v4","electrotutor-line-draft-v3",legacyDraftKey]
    .map(key=>localStorage.getItem(key)).find(value=>value!==null);
   if (!data) return;
   const restored = readLineArchive(data, true);
   setModel(restored.model);setLayout(restored.layout);setDetached(restored.detached);setEmpty(restored.empty);
   setInk(restored.ink);setInkLinks(restored.inkLinks);
    setPointMounted(!!restored.pointMounted);
   if (restored.circuit) {
    setCircuit(restored.circuit);
    setElectricalInput({ circuit: restored.circuit, detached: restored.detached });
    setEditorSeed(restored.circuit);
    setEditorRevision(value=>value+1);
   }
   setSavedDocument(JSON.stringify({
    model:restored.model,layout:restored.layout,detached:restored.detached,
    ...(restored.ink.length?{ink:restored.ink}:{}),...(restored.inkLinks.some(Boolean)?{inkLinks:restored.inkLinks}:{}),
     ...(restored.empty?{empty:true}:{}),...(restored.circuit?{circuit:restored.circuit}:{}),
     ...(restored.pointMounted?{pointMounted:true}:{}),
   }));
  }catch(error){failedRestore.current=true;setActionError(networkError(String(error),language));}
 },[language]);
 useEffect(()=>setMounted(true),[]);
 function cancelCalculation(){
  ++request.current;
  worker.current?.terminate();
  worker.current=null;
  setBusy(false);setRunning(false);
  setError(ru?"Расчёт отменён.":"Розрахунок скасовано.");
 }
 useEffect(()=>{
  const id=++request.current;
  setProgress(0);
   setDiagnostic(undefined);
   setLocatedDiagnostic(undefined);
  if(empty){setBusy(false);setError("");return;}
   if(!simulation){
    setBusy(false);setRunning(false);setDiagnostic(graphProjection?.diagnostic);
    setError(graphProjection?.diagnostic ? circuitDiagnosticText(graphProjection.diagnostic,language) : "");
    return;
   }
  const errors=validateNetwork(model);
  if(errors.length){setBusy(false);setError(networkError(errors.join("; "),language));return;}
  setBusy(true);setError("");
   function workerFailure(){
    const issue=makeCircuitDiagnostic("transient-line","transient-worker-unavailable","defect","integration");
    setDiagnostic(issue);setError(circuitDiagnosticText(issue,language));setBusy(false);setRunning(false);
   }
   let w:Worker;
   try{w=new Worker(new URL("../transient/network.worker.ts",import.meta.url),{type:"module"});}
   catch{workerFailure();return;}
   worker.current=w;
   w.onmessage=({data}:MessageEvent<{id:number;run?:LineRun;partialRun?:GraphWaveRun;error?:string;diagnostic?:CircuitDiagnostic;progress?:number}>)=>{
    if(data.id!==request.current)return;
    if(data.progress!==undefined){setProgress(data.progress);return;}
    setBusy(false);
    if(data.error){
     setDiagnostic(data.diagnostic);
     setError(data.diagnostic ? circuitDiagnosticText(data.diagnostic,language,networkError(data.error,language)) : networkError(data.error,language));
     setRunning(false);
     if(data.partialRun){setRun(data.partialRun);setDomains(limits(data.partialRun));}
     return;
    }
    if(data.run){
     setRun(data.run);
     if(!preserve.current)setDomains(limits(data.run));
     setProbe(value=>Math.min(value,totalLength(data.run!.config)));
     setError("");
    }
   };
   w.onerror=workerFailure;
   const timer=setTimeout(()=>{if(request.current===id)w.postMessage({id,config:simulation,reportDevices});},120);
  return()=>{clearTimeout(timer);w.terminate();if(worker.current===w)worker.current=null;};
 },[model,simulation,graphProjection,language,empty,retry,ru,reportDevices]);
 useEffect(()=>{if(!running)return;let frame=0,last:number|undefined;const media=matchMedia("(prefers-reduced-motion: reduce)");const stop=()=>{if(document.hidden||media.matches)setRunning(false);};if(document.hidden||media.matches){setRunning(false);return;}const tick=(now:number)=>{if(last!==undefined){const dt=Math.min(.1,(now-last)/1000)*speedRef.current*runDuration/8;const next=Math.min(runDuration,timeRef.current+dt);timeRef.current=next;setTime(next);if(next>=runDuration){setRunning(false);return;}}last=now;frame=requestAnimationFrame(tick);};frame=requestAnimationFrame(tick);document.addEventListener("visibilitychange",stop);media.addEventListener("change",stop);return()=>{cancelAnimationFrame(frame);document.removeEventListener("visibilitychange",stop);media.removeEventListener("change",stop);};},[running,runDuration]);
 function apply(next:Document,keep=false,fromEditor=false){
  const document = next.circuit ?? initialCircuit;
  const nextPointMounted = !!next.pointMounted;
  const graphChanged = nextPointMounted && (!pointMounted ||
    !sameEmbeddedLineCircuit(electricalInput.circuit,electricalInput.detached,document,next.detached));
  if (graphChanged) setElectricalInput({ circuit: document, detached: next.detached });
  setCircuit(document);
  if (!fromEditor && document !== circuit) {
   setEditorSeed(document);
   setEditorRevision(value=>value+1);
  }
  setInk(next.ink??[]);
  setInkLinks(next.inkLinks??[]);
  setLayout(next.layout);
  setDetached(next.detached);
  setEmpty(!!next.empty);
  setPointMounted(nextPointMounted);
  if(next.model===model&&!!next.empty===empty&&!graphChanged&&nextPointMounted===pointMounted)return;
  preserve.current=keep;
  setRevision(v=>v+1);
  if(!keep){setRunning(false);setTime(0);timeRef.current=0;setTimeZoom(1);setWindowCenter(0);}
  setModel(next.model);
  setProbe(x=>Math.min(x,totalLength(next.model)));
 }
 function edit(next:Network,keep=false,nextLayout=layout,nextDetached=detached,nextEmpty=empty,nextInk=ink,nextLinks=inkLinks,nextCircuit?:string,fromEditor=false,mountedGraph?:boolean){
  if(next!==model&&sameNetwork(next,model))next=model;
  const sameLayout = JSON.stringify(nextLayout) === JSON.stringify(layout);
  const sameDetached = JSON.stringify(nextDetached) === JSON.stringify(detached);
  const keepDrawing = !nextEmpty && !empty && sameLayout && sameDetached &&
   (next === model || sameNetwork({ ...model, durationS: next.durationS }, next));
  let circuitForEdit: string;
  try {
   circuitForEdit = nextCircuit ?? (keepDrawing ? circuit :
    serializeLineCircuit(next,nextLayout,nextDetached,nextEmpty,circuit));
  } catch (error) {
   setActionError(networkError(String(error),language));
   return;
  }
  const nextPointMounted = !nextEmpty && (mountedGraph ?? (keepDrawing && pointMounted));
  if(circuitForEdit===circuit&&next===model&&sameLayout&&sameDetached&&nextEmpty===empty&&nextInk===ink&&nextLinks===inkLinks&&nextPointMounted===pointMounted)return;
  failedRestore.current=false;
  setActionError("");
  setActionDiagnostic(undefined);
  past.current.push({model,layout,detached,ink,inkLinks,empty,circuit,pointMounted});
  if(past.current.length>40)past.current.shift();
  future.current=[];
  const mountedDrawing=nextPointMounted&&nextInk.length?parseCircuit(circuitForEdit).drawing:undefined;
  const validLinks=nextInk.length ? nextLinks.map(link=>{
   if(!link)return null;
   if(!mountedDrawing)return linkMatches(link,next,nextDetached,nextEmpty)?link:null;
   if(!lineInkLinkMatchesDrawing(link,mountedDrawing))return null;
   const target=link.target;
   return target.kind==="detached"&&!nextDetached.some(part=>part.id===target.id)?
    {...link,target:{kind:"contact" as const,id:target.id}}:link;
  }) : [];
  apply({model:next,layout:nextLayout,detached:nextDetached,ink:nextInk,inkLinks:validLinks,empty:nextEmpty,
   circuit:circuitForEdit,pointMounted:nextPointMounted},keep,fromEditor);
 }
 function history(direction:"undo"|"redo"){
  const from=direction==="undo"?past:future,to=direction==="undo"?future:past,next=from.current.pop();
  if(!next)return;
  to.current.push({model,layout,detached,ink,inkLinks,empty,circuit,pointMounted});
  apply(next);
 }
 const selected=selection&&(!empty||selection.kind==="detached")&&(selection.kind==="detached"?detached.some(part=>part.id===selection.id):selection.kind==="line"?model.sections.some(s=>s.id===selection.id):
  selection.kind==="shunt"?model.shunts.some(sh=>sh.node===selection.node):selection.kind==="contact"?[...model.series??[],...model.branches??[]].some(link=>link.id===selection.id):selection.kind==="load"&&selection.id?!!findLoad(model.load,selection.id):true)?selection:null;
 function deleteSection(index:number){
  const result=removeSection(model,index);
  if("error" in result){
   setActionError(result.error==="attached-contacts"?(ru?"Сначала перенесите или удалите элементы в соседних узлах.":"Спочатку перенесіть або видаліть елементи в сусідніх вузлах."):result.error==="merge-shunts"?(ru?"Удалите один из двух шунтов перед объединением узлов.":"Видаліть один із двох шунтів перед об’єднанням вузлів."):networkError(result.error!,language));
   return;
  }
  if(result.confirm&&!window.confirm(ru?"После удаления подключения правого узла перейдут на соседний узел. Продолжить?":"Після видалення підключення правого вузла перейдуть на сусідній вузол. Продовжити?"))return;
  edit(result.model,false,withoutSectionLayout(layout,model.sections[index].id));
  setSelection(null);
 }
 function seek(t:number){setRunning(false);const next=Math.max(0,Math.min(runDuration,t));timeRef.current=next;setTime(next);}
 function physicalEvent(id:string,value:number,kind:"resistance"|"switch"="resistance"){
  if(run.method!=="exact-fronts"){setRunning(false);setError(ru?"Живые события поддержаны для резистивной схемы. Для RLC используйте пересчёт.":"Живі події підтримано для резистивної схеми. Для RLC використайте перерахунок.");return;}
  const prior=model.events.filter(e=>e.target===id&&e.atS<=time).sort((a,b)=>a.atS-b.atS).at(-1)?.value??findLoad(model.load,id)?.value??Number(findLoad(model.load,id)?.closed??true);
  edit({...model,events:[...model.events.filter(e=>!(e.target===id&&Math.abs(e.atS-time)<1e-12)),{id:`event-${Date.now()}`,atS:time,target:id,kind,value,previous:prior}]},true);
 }
 function changeLoad(load:Network["load"]){
  if(mode==="live"&&time>0){
   const all=(item:Network["load"]):Network["load"][]=>[item,...(item.children?.flatMap(all)??[])];
   const changed=all(load).filter(item=>{
    const current=findLoad(effectiveLoad,item.id);
    return item.kind==="switch"&&current?.kind==="switch"&&current.closed!==item.closed;
   });
   if(changed.length===1){physicalEvent(changed[0].id,Number(changed[0].closed),"switch");return;}
  }
  const retainBase=(item:Network["load"]):Network["load"]=>{
   const base=findLoad(model.load,item.id),current=findLoad(effectiveLoad,item.id);
   const children=item.children?.map(retainBase);
   if(base?.kind!==item.kind||current?.kind!==item.kind)return {...item,children};
   return {...item,value:current.value===item.value?base.value:item.value,
    closed:current.closed===item.closed?base.closed:item.closed,children};
  };
  const next=loadReplacement(model,retainBase(load));
  if(validateNetwork(next).includes("reactive-live-events-not-supported:recalculate")){
   if(!window.confirm(ru?"Для расчёта с RLC нужно удалить записанные события. Продолжить?":"Для розрахунку з RLC потрібно видалити записані події. Продовжити?"))return;
   edit({...next,events:[]});
   return;
  }
  edit(next);
 }
 const graphDisplay = isGraphRun(run);
 const sectionId = run.config.sections.find(section=>section.id===graphSection)?.id??run.config.sections[0].id;
 const plotRun = useMemo(()=>graphDisplay ? selectedSectionRun(run,sectionId)! : run,[graphDisplay,run,sectionId]);
 const L=totalLength(plotRun.config),readProbe=Math.min(probe,L),reading=at(plotRun,readProbe,observedTime),effectiveLoad=useMemo(()=>{const l=structuredClone(model.load);for(const e of model.events.filter(e=>e.atS<=time).sort((a,b)=>a.atS-b.atS)){const element=findLoad(l,e.target);if(element){if(e.kind==="switch")element.closed=!!e.value;else element.value=e.value;}}return l;},[model,time]);
 const spatialU=useMemo(()=>spatial(plotRun,observedTime,"u"),[plotRun,observedTime]),spatialI=useMemo(()=>spatial(plotRun,observedTime,"i"),[plotRun,observedTime]);
 const windowWidth=runDuration/timeZoom;
 const timeStart=Math.max(0,Math.min(runDuration-windowWidth,windowCenter-windowWidth/2)),timeEnd=timeStart+windowWidth;
 const traceU=useMemo(()=>timeTrace(plotRun,readProbe,"u",timeStart,timeEnd),[plotRun,readProbe,timeStart,timeEnd]),
  traceI=useMemo(()=>timeTrace(plotRun,readProbe,"i",timeStart,timeEnd),[plotRun,readProbe,timeStart,timeEnd]);
 const cost=useMemo(()=>empty?null:estimateNetwork(model),[model,empty]);
 const earliest=Math.max(1e-9,model.source.onS,model.source.offS??0,...model.events.map(event=>event.atS),
  ...contactsOf(model).map(link=>link.switch?.atS??0));
 const parsedDuration=durationDraft===null?null:parseExperimentDuration(durationDraft);
 function duration(seconds:number){
  if(seconds<earliest){setActionError(ru?"Длительность должна включать все коммутации.":"Тривалість має охоплювати всі комутації.");return;}
  edit({...model,durationS:seconds});
 }
 const legacyRun = isGraphRun(run) ? undefined : run;
 const firstWave = at(plotRun,0,observedTime), lastWave = at(plotRun,L,observedTime);
 const source = legacyRun ? nodePort(legacyRun,legacyRun.config.source.node,time) : {u:firstWave.u,intoLines:firstWave.i};
 const loadPort = legacyRun ? nodePort(legacyRun,legacyRun.config.sections.length,time) : {u:lastWave.u,intoLines:-lastWave.i};
 const boundary=sectionBoundaries(plotRun.config);
 const numericErrors=empty||pointMounted?[]:validateNetwork(model);
 const currentRun=!!simulation&&JSON.stringify(run.config)===JSON.stringify(simulation);
 const valid=!empty&&mounted&&!numericErrors.length&&!busy&&!error&&currentRun;
 const canInspectPartial=!valid&&currentRun&&isGraphRun(run)&&run.completedS>0&&!busy;
 const documentValue=JSON.stringify({model,layout,detached,...(ink.length?{ink}:{}),...(inkLinks.some(Boolean)?{inkLinks}:{}),
  ...(empty?{empty:true}:{}),...(circuit?{circuit}:{}),...(pointMounted?{pointMounted:true}:{})});
 const circuitAnalysis = useMemo(() => {
  try { return analyzeLineCircuit(circuit, model); } catch { return null; }
 }, [circuit, model]);
 const activeArchiveEquivalent = circuitAnalysis !== null &&
  sameNetwork({ ...circuitAnalysis.model, durationS: model.durationS }, model);
 const nativeOutputShort = useMemo(()=>!pointMounted&&model.load.kind==="wire"&&matchesMountedOutputShort(circuit,model,detached),
  [pointMounted,model,circuit,detached]);
 const version5=pointMounted||!!circuitAnalysis?.equivalents.size||!!inputContact(model)||!activeArchiveEquivalent||model.source.currentA!==undefined||ink.length>0||empty||detached.length>0||Object.entries(layout).some(([key,value])=>key.startsWith("@x-")||key.startsWith("@rot-")||value<50||value>110)||
  (contactsOf(model).some(link=>link.component)||hasLineLoss(model));
 const inspectedDiode=selected?.kind==="contact"?contactsOf(model).find(link=>link.id===selected.id):undefined;
 const diodePoint=!valid||!legacyRun?undefined:inspectedDiode?.component?.kind==="diode"?
  (inspectedDiode.component.diode.reversed?-1:1)*branchVoltage(legacyRun,inspectedDiode,time):
  legacyRun.config.load.kind==="diode"?(legacyRun.config.load.diode?.reversed?-1:1)*at(run,L,time).u:undefined;
 const saveLocal=()=>{try{if(lineArchiveSize(documentValue)>lineArchiveByteLimit||validateNetwork(model).length)throw Error();localStorage.setItem(draftKey,documentValue);setSavedDocument(documentValue);return true;}catch{return false;}};
 useEffect(()=>{
  if(!mounted||failedRestore.current||documentValue===savedDocument||lineArchiveSize(documentValue)>lineArchiveByteLimit||validateNetwork(model).length)return;
  try{localStorage.setItem(draftKey,documentValue);setSavedDocument(documentValue);}catch{/* Explicit save and navigation guard remain available. */}
 },[mounted,documentValue,savedDocument,model]);
 function calculateCircuit(text: string): void | false {
  const { drawing } = parseCircuit(text);
  setActionError("");
  setActionDiagnostic(undefined);
  if (!hasDistributedLineOverrides(drawing.topology)) {
   try {
    const converted=transientCircuitMode.readModel(text);
    edit({...converted,durationS:Math.max(model.durationS,converted.durationS)},false,layout,detached,false,ink,inkLinks,text,true);
    setSelection(null);
    return;
   } catch { /* The common graph can represent linear wiring beyond a cascade. */ }
  }
  try {
   simulateGraphNetwork(projectEmbeddedLineGraph(text,model.durationS,detached),{stopAfterInitialization:true});
  } catch(error) {
   const issue=legacyTransientDiagnostic(error,"editing");
   setActionError(circuitDiagnosticText(issue,language));
   setActionDiagnostic(issue);
   return false;
  }
  edit(model,false,layout,detached,false,ink,inkLinks,text,true,true);
  setSelection(null);
 }
 function editCircuit(text: string, change?: CircuitDocumentChange): boolean {
  const { drawing } = parseCircuit(text);
  if (!pointMounted && change?.kind === "point-edit" && matchesMountedOutputShort(text,model,detached)) {
   edit({...model,load:{id:model.load.id,kind:"wire"}},false,layout,detached,false,ink,inkLinks,text,true,false);
   return true;
  }
  const candidateDetached = new Set(detached.map(part => part.id));
  if (change?.kind === "detached-copy") candidateDetached.add(change.componentId);
  if (change?.kind === "attach-copy") candidateDetached.delete(change.componentId);
  const linkedPins = new Set(drawing.topology.wires.flatMap(({ from, to }) => [from, to]));
  const hasOverrides=hasDistributedLineOverrides(drawing.topology);
  if (pointMounted || hasOverrides || detached.length>0 || change?.kind === "detached-copy" || change?.kind === "attach-copy") {
   const nextDetached = drawing.topology.components.flatMap(part => {
    if (!candidateDetached.has(part.id) || part.terminals.some(pin => linkedPins.has(pin))) return [];
    const template = detachedTemplate(part);
    return template ? [{ ...template, ...drawing.positions[part.id], id: part.id }] : [];
   });
   const mountedGraph=pointMounted||hasOverrides||!sameEmbeddedLineCircuit(circuit,detached,text,nextDetached);
   edit(model,change?.kind === "geometry"||!mountedGraph,layout,nextDetached,false,ink,inkLinks,text,true,mountedGraph);
   return true;
  }
  try {
   const next = transientCircuitMode.readModel(text);
   if (!isLineArchiveGraph(text) && !pointMounted) return false;
   const parts = detached.flatMap(part => {
    const component = drawing.topology.components.find(item => item.id === part.id);
    const position = drawing.positions[part.id];
    if (!component || !position) return [];
    const template = detachedTemplate(component);
    return [{ ...part, kind: template?.kind ?? part.kind, template: template?.template ?? part.template,
      x: position.x, y: position.y, rotation: position.rotation }];
   });
   edit({ ...next, durationS: Math.max(model.durationS, next.durationS) }, false, layout, parts, false, ink, inkLinks, text, true, false);
   return true;
  } catch {
   if (change?.kind === "point-edit" && isLineArchiveGraph(text)) {
    edit(model,false,layout,detached,false,ink,inkLinks,text,true,true);
    return true;
   }
   if (isLineArchiveGraph(text)) edit(model, true, layout, detached, empty, ink, inkLinks, text, true);
   return false;
  }
 }
 const activeCircuit = activeArchiveEquivalent || nativeOutputShort || pointMounted || detached.length>0 ? circuit : undefined;
 const readings = useMemo(() => {
  const values = new Map<string, LineReading>();
  if (!valid || !circuit) return new Map<string, CircuitReading>();
  let offset = 0;
  for (const section of run.config.sections) {
   const sample = at(run, offset + section.lengthM / 2, time);
   offset += section.lengthM;
   values.set(section.id, { voltage: sample.u, current: sample.i });
  }
  for (const branch of legacyRun ? contactsOf(legacyRun.config) : []) {
   const voltage = branchVoltage(legacyRun!,branch,time);
   const equivalent = circuitAnalysis?.equivalents.has(branch.id);
   values.set(branch.id, { voltage, ...(equivalent && branch.resistanceOhm ? { current: voltage / branch.resistanceOhm } : {}) });
  }
  if(legacyRun){
   const loadVoltage = nodePort(legacyRun,legacyRun.config.sections.length,time).u;
   if (!legacyRun.config.load.children?.length && legacyRun.config.load.kind !== "open") {
    values.set(legacyRun.config.load.id, { voltage: loadVoltage });
   }
   for (const [id, reading] of resistiveLoadReadings(legacyRun.config.load, loadVoltage, legacyRun.config.events, time)) {
    values.set(id, reading);
   }
  }
  for (const [id, trace] of Object.entries(run.deviceTraces ?? {})) {
   values.set(id, {
    voltage: historyValue(trace.voltage,time,true),
    current: historyValue(trace.current,time,true),
   });
  }
  const resolved = activeArchiveEquivalent && circuitAnalysis && (circuitAnalysis.equivalents.size || circuitAnalysis.resultPolarity.size)
   ? liftLineReadings(values, circuitAnalysis.equivalents, circuitAnalysis.resultPolarity) : values;
  return new Map<string, CircuitReading>([...resolved].map(([id, sample]) => [id, {
   voltage: formatEngineeringValue(sample.voltage,"V",language),
   ...(sample.current === undefined ? {} : { current: formatEngineeringValue(sample.current,"A",language) }),
  }]));
 }, [valid, circuit, run, legacyRun, time, language, activeArchiveEquivalent, circuitAnalysis]);
 const navigationDialog=useUnsavedChanges({dirty:documentValue!==savedDocument,onSave:saveLocal,language});
 const exportModel=()=>{if(!saveLocal()){setActionError(ru?"Не удалось сохранить схему локально":"Не вдалося зберегти схему локально");return;}const data=JSON.stringify({schema:version5?"electrotutor-line-v5":requiresV4(model)?"electrotutor-line-v4":model.series?.length||model.branches?.length?"electrotutor-line-v3":"electrotutor-line-v2",model,layout,...(circuit?{circuit}:{}),...(version5?{detached,...(ink.length?{ink}:{}),...(inkLinks.some(Boolean)?{inkLinks}:{}),...(empty?{empty:true}:{}),...(pointMounted?{pointMounted:true}:{})}:{})}),url=URL.createObjectURL(new Blob([data],{type:"application/json"})),a=document.createElement("a");a.href=url;a.download="electrotutor-line.json";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
 const start=()=>{if(time>=runDuration)seek(0);setRunning(true);};
 const eventTimes=[0,...run.events,runDuration].sort((a,b)=>a-b),next=eventTimes.find(t=>t>time+1e-12),previous=[...eventTimes].reverse().find(t=>t<time-1e-12);
 const units=(v:number,unit:string)=>formatEngineeringValue(v,unit,language);
 function exportTrace(format:"json"|"csv"){
  if(!valid)return;
  const rows=experimentRows(plotRun,readProbe,runDuration);
  const content=format==="csv"
   ? ["time_s,voltage_V,current_A",...Array.from(rows,row=>row.join(","))].join("\n")
   : JSON.stringify({
      schema:isGraphRun(run)?"electrotutor-line-experiment-v2":"electrotutor-line-experiment-v1",
      circuit:{model:run.config,layout,detached,...(isGraphRun(run)?{circuit}:{}),...(ink.length?{ink}:{}),...(inkLinks.some(Boolean)?{inkLinks}:{})},
      time:{startS:0,endS:runDuration,currentS:time,stepS:run.stepS},
      method:run.method,
      probeM:readProbe,
      ...(graphDisplay?{sectionId}:{}),
      units:{position:"m",time:"s",voltage:"V",current:"A"},
      columns:["time_s","voltage_V","current_A"],
      measurements:Array.from(rows),
     });
  const url=URL.createObjectURL(new Blob([content],{type:format==="csv"?"text/csv":"application/json"}));
  const link=document.createElement("a");
  link.href=url;link.download="electrotutor-line-experiment."+format;link.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
 }
 const plot=(axis:"x"|"t",q:"u"|"i")=>{const pts=axis==="x"?(q==="u"?spatialU:spatialI):(q==="u"?traceU:traceI),curves=[{label:axis==="x"?`${q.toUpperCase()}(x)`:`${q.toUpperCase()}(t)`,color:axis==="x"||q==="u"?"blue":"orange",points:pts}];if(waves&&axis==="x"){curves.push({label:ru?`Прямая ${q.toUpperCase()}⁺`:`Пряма ${q.toUpperCase()}⁺`,color:"red",points:spatial(plotRun,observedTime,q==="u"?"forward":"forwardI")});curves.push({label:ru?`Обратная ${q.toUpperCase()}⁻`:`Зворотна ${q.toUpperCase()}⁻`,color:"green",points:spatial(plotRun,observedTime,q==="u"?"backward":"backwardI")});}
  return <EngineeringPlot compact={axis==="x"} plot={{xLabel:axis==="x"?"x, m":"t, s",yLabel:q==="u"?"U, V":"I, A",xMax:axis==="x"?L:timeEnd,xMin:axis==="t"?timeStart:0,yMin:domains[q][0],yMax:domains[q][1],curves:curves.map((c,j)=>({...c,dash:j>0}))}} language={language} domains={{x:axis==="x"?[0,L]:[timeStart,timeEnd],y:domains[q]}} selected={[axis==="x"?readProbe:time,reading[q]]} cursorTime={axis==="t"&&time>=timeStart&&time<=timeEnd?time:undefined} verticals={axis==="x"?boundary:undefined} onSelect={p=>axis==="x"?setProbe(Math.max(0,Math.min(L,p[0]))):seek(p[0])} label={`${q.toUpperCase()}(${axis})`} legendClass="network-legend"/>;
 };
 const lineOperations = useLineOperations({
  model, layout, detached, empty, ink, links: inkLinks, language, selection: selected, pointMounted,
  onGraphInk: (drawing,strokes,link,index)=>{
   if(!pointMounted)return false;
   const {settings,title}=parseCircuit(circuit);
   const text=serializeCircuit(drawing,settings,title);
   const target=link.target;
   let parts=detached;
   if(target.kind==="detached"){
    const component=drawing.topology.components.find(part=>part.id===target.id);
    const template=component&&detachedTemplate(component);
    const position=drawing.positions[target.id];
    if(!template||!position)return false;
    parts=[...detached.filter(part=>part.id!==target.id),{...template,...position,id:target.id}];
   }
   const marks=index===undefined?[...ink.slice(-19),strokes]:ink.map((mark,i)=>i===index?strokes:mark);
   const links=ink.map((_,i)=>inkLinks[i]??null);
   const nextLinks=index===undefined?[...links.slice(-19),link]:links.map((item,i)=>i===index?link:item);
   edit(model,false,layout,parts,empty,marks,nextLinks,text,false,true);
   return true;
  },
  onRemoveInk: index=>{
   if(!pointMounted||inkLinks[index])return;
   edit(model,true,layout,detached,empty,ink.filter((_,i)=>i!==index),inkLinks.filter((_,i)=>i!==index),circuit,false,true);
  },
  onAccept: (next,item,nextLayout,nextDetached,strokes,kind,index)=>{
     const target: InkTarget | null = item?.kind==="load" ? {kind:"load",id:item.id??next.load.id} :
       item?.kind==="shunt" ? null : item;
     const link=target?{target,kind}:null;
     const links=ink.map((_,i)=>inkLinks[i]??null);
     const nextInk=index===undefined?[...ink.slice(-19),strokes]:ink.map((mark,i)=>i===index?strokes:mark);
     // Replacing an excitation gives ownership to its latest mark.
     const nextLinks=index===undefined
       ? [...links.slice(-19).map(before=>target&&before&&sameInkTarget(before.target,target)?null:before),link]
       : links.map((before,i)=>i===index?link:before);
     if(pointMounted){
      const mountedLinks=index===undefined ? [...links.slice(-19),null] : links;
      edit(model,true,layout,detached,empty,nextInk,mountedLinks,circuit,false,true);
      return;
     }
     edit(next,false,nextLayout,nextDetached,item&&item.kind!=="detached"?false:empty,nextInk,nextLinks);
     setSelection(item);
    },
  onCommit: (next,item,previous)=>{
     const target: InkTarget | null=item.kind==="load"?{kind:"load",id:item.id??next.load.id}:item.kind==="shunt"?null:item;
     const from: InkTarget | undefined=previous?.kind==="load"?{kind:"load",id:previous.id??model.load.id}:
       previous?.kind==="shunt"?undefined:previous;
     const links=inkLinks.map(link=>{
      if(!link||!target)return link;
      if(from&&sameInkTarget(link.target,from))return {...link,target};
      return sameInkTarget(link.target,target)&&item.kind==="load"?null:link;
     });
     const nextParts=previous?.kind==="detached"?detached.filter(part=>part.id!==previous.id):detached;
     edit(next,false,layout,nextParts,false,ink,links);
     setSelection(item);
    },
  onDetach: (item,part)=>{
     let next:Network;
     let nextLayout=layout;
     if(item.kind==="contact")next={...model,series:model.series?.filter(link=>link.id!==item.id),branches:model.branches?.filter(link=>link.id!==item.id)};
     else if(item.kind==="shunt")next={...model,shunts:model.shunts.filter(shunt=>shunt.node!==item.node)};
     else if(item.kind==="load"){
      const load=findLoad(model.load,item.id??model.load.id);
      if(!load||load.children?.length||load.kind==="open")return;
      next=loadReplacement(model,removeLoad(model.load,load.id));
     }else if(item.kind==="line"){
      const result=removeSection(model,model.sections.findIndex(section=>section.id===item.id));
      if("error" in result||result.confirm){setActionError(ru?"Сначала перенесите подключения линии.":"Спочатку перенесіть підключення лінії.");return;}
      next=result.model;
      nextLayout=withoutSectionLayout(layout,item.id);
     }else return;
     const errors=validateNetwork(next);
     if(errors.length){setActionError(networkError(errors.join("; "),language));return;}
     const target: InkTarget | null = item.kind==="load" ? {kind:"load",id:item.id??model.load.id} :
       item.kind==="contact" || item.kind==="line" ? item : null;
     const links=inkLinks.map(link=>link&&target&&sameInkTarget(link.target,target)
       ? {...link,target:{kind:"detached",id:part.id} as const,kind:link.kind==="ground"?"wire" as const:link.kind} : link);
     edit(next,false,nextLayout,[...detached,part],empty,ink,links);setSelection({kind:"detached",id:part.id});
    },
  onDelete: item=>{
     if(item.kind==="load"&&findLoad(model.load,item.id??model.load.id)?.children?.length&&
        !window.confirm(ru?"Удалить нагрузку и все её элементы?":"Видалити навантаження та всі його елементи?"))return;
     if(item.kind==="line"){deleteSection(model.sections.findIndex(line=>line.id===item.id));return;}
     if(item.kind==="detached")edit(model,true,layout,detached.filter(part=>part.id!==item.id));
     else if(item.kind==="contact")edit({...model,series:model.series?.filter(link=>link.id!==item.id),branches:model.branches?.filter(link=>link.id!==item.id)});
     else if(item.kind==="shunt")edit({...model,shunts:model.shunts.filter(shunt=>shunt.node!==item.node)});
     else if(item.kind==="load")edit(loadReplacement(model,removeLoad(model.load,item.id??model.load.id)));
     else {setActionError(ru?"Источник необходим для расчёта.":"Джерело потрібне для розрахунку.");return;}
     setSelection(null);
    },
  onDetached: next=>edit(model,true,layout,next),
  onSelect: setSelection,
  onContactClosed: id=>{
   if (pointMounted && graphProjection?.model) return graphSwitchClosed(graphProjection.model,id,observedTime);
   const contact=contactsOf(model).find(item=>item.id===id);
   if(contact?.switch)return contactClosed(contact,time);
   const load=findLoad(effectiveLoad,id);
   return load?.kind==="switch"?load.closed:undefined;
  },
  onProbe: index=>{if(index>=0)setProbe(model.sections.slice(0,index).reduce((sum,line)=>sum+line.lengthM,0)+model.sections[index].lengthM/2);},
  inspector: arm=>selected&&selected.kind!=="detached"&&<NetworkInspector selection={selected} model={model} load={effectiveLoad} language={language}
   onEdit={next=>{const errors=validateNetwork(next);if(errors.length)setActionError(networkError(errors.join("; "),language));else edit(next);}}
   onMove={arm} onDeleteLine={deleteSection} onChangeLoad={changeLoad} onResistance={physicalEvent}
   live={mode==="live"} time={time} onMode={setMode} diodePoint={diodePoint} onDuration={durationS=>edit({...model,durationS})}/>,
 });
 const selectedPartId = useMemo(() => archivedPartId(parseCircuit(editorSeed).drawing, selected, model.load), [editorSeed, selected, model.load]);
 const playback = (
   <div className="network-dock">
   <div className="network-toolbar" role="group" aria-label={ru?"Управление симуляцией":"Керування симуляцією"}>
     <button type="button" className="network-play" disabled={!valid||running} aria-busy={busy&&!empty} onClick={start}>
      {busy&&!empty ? <LoaderCircle size={16} className="network-play-spinner" aria-hidden="true"/> : <Play size={16} aria-hidden="true"/>}
      Пуск
     </button>
     <button type="button" disabled={!running} onClick={()=>setRunning(false)}><Pause size={16} aria-hidden="true"/>Пауза</button>
     <button type="button" disabled={!running&&time===0} onClick={()=>seek(0)}><Square size={16} aria-hidden="true"/>Стоп</button>
     <label className="network-speed-choice"><span>{ru?"Скорость":"Швидкість"}</span><select value={speed} onChange={event=>setSpeed(Number(event.target.value))}>
      {speeds.map(value=><option key={value} value={value}>×{value<1?"1/"+1/value:value}</option>)}
     </select></label>
   </div>
   </div>
 );
 const timing = (
   <details className="network-timing">
    <summary>{ru?"Время":"Час"} · {experimentTimeLabel(time,language)}</summary>
    <div>
     <div className="network-duration">
      <label className="network-field">
       <span>{ru?"Длительность расчёта":"Тривалість розрахунку"}</span>
       <input type="text" placeholder="10 ms" value={durationDraft??experimentTimeLabel(model.durationS,language,true)}
        aria-invalid={durationDraft!==null&&(parsedDuration===null||parsedDuration<earliest||parsedDuration>10)}
        onChange={event=>setDurationDraft(event.target.value)}
        onBlur={()=>{
         if(durationDraft===null)return;
         const seconds=parsedDuration;
         if(seconds===null||seconds>10){
          setActionError(ru?"Введите длительность до 10 s с единицей s, ms или µs.":"Введіть тривалість до 10 s з одиницею s, ms або µs.");
          return;
         }
         duration(seconds);
         if(seconds>=earliest)setDurationDraft(null);
        }}
        onKeyDown={event=>{if(event.key==="Enter")event.currentTarget.blur();if(event.key==="Escape")setDurationDraft(null);}}/>
      </label>
      <div className="network-buttons">{[.001,.01,.1,1,10].map(seconds=><button type="button" key={seconds} onClick={()=>{setDurationDraft(null);duration(seconds);}}>{experimentTimeLabel(seconds,language)}</button>)}</div>
      {cost?.kind==="numeric"&&<small>{n(cost.steps,language)} {ru?"шагов":"кроків"} · {n(cost.bytes/1048576,language)} MiB {ru?"данных":"даних"}{cost.steps>cost.limit?(ru?" · превышен расчётный бюджет":" · перевищено розрахунковий бюджет"):""}</small>}
     </div>
     <NumberEdit label={ru?"Физическое время t, ms":"Фізичний час t, ms"} value={time*1000} min={0} max={runDuration*1000} onChange={v=>seek(v/1000)}/>
     <input type="range" aria-label={ru?"Курсор времени":"Курсор часу"} min="0" max={runDuration} step={runDuration/2000} value={time} onChange={e=>seek(Number(e.target.value))}/>
     <div className="network-buttons">
      <button type="button" onClick={()=>seek(previous??Math.max(0,time-runDuration/100))}>← {ru?"Шаг":"Крок"}</button>
      <button type="button" onClick={()=>seek(next??Math.min(runDuration,time+runDuration/100))}>{ru?"Шаг":"Крок"} →</button>
      <button type="button" disabled={next===undefined||run.method!=="exact-fronts"} onClick={()=>next!==undefined&&seek(next)}>{ru?"Следующий фронт":"Наступний фронт"}</button>
     </div>
     <label>{ru?"Окно времени":"Вікно часу"} <select value={timeZoom} onChange={event=>{setWindowCenter(time);setTimeZoom(Number(event.target.value));}}>
      {[1,2,5,10,50,100].map(factor=><option key={factor} value={factor}>×{factor}</option>)}
     </select></label>
     {timeZoom>1&&<label>{ru?"Центр окна":"Центр вікна"} <input type="range" min={0} max={runDuration} step={runDuration/2000} value={windowCenter} onChange={event=>setWindowCenter(Number(event.target.value))}/></label>}
    </div>
   </details>
 );
 return <fieldset disabled={!mounted} aria-hidden={!mounted} className="lab-hydration-guard"><div className="network-lab" data-network-lab data-calculation-ready={valid?"true":"false"} data-method={run.method} data-model-revision={revision} data-current-time={time} data-current-speed={speed} data-probe-u={reading.u} data-probe-i={reading.i}>
  <div className="network-plot-grid">
  <section className="network-workbench" aria-label={ru?"Конструктор линий":"Конструктор ліній"}>
   <CircuitEditor key={editorRevision} language={language} embedded mode={transientCircuitMode} initial={editorSeed} activeDocument={activeCircuit} initialSelection={selectedPartId}
    onCalculate={calculateCircuit} readings={readings} extension={lineOperations}
    diagnostic={actionDiagnostic??diagnostic} diagnosticFocus={!!locatedDiagnostic&&locatedDiagnostic===(actionDiagnostic??diagnostic)}
    afterBoard={(valid||canInspectPartial)&&<div className="network-spatial-plots">
     <div ref={voltagePlot}>{plot("x","u")}</div>
     <div>{plot("x","i")}</div>
    </div>}
    onDocumentChange={editCircuit} onClear={()=>{
     edit(structuredClone(DEFAULT_NETWORK),false,{},[],true,[],[]);
     setSelection(null);
    }}
    history={{back:()=>history("undo"),forward:()=>history("redo"),canUndo:!!past.current.length,canRedo:!!future.current.length}}/>
   <details className="circuit-lab-tools">
    <summary role="button">{ru?"Ещё инструменты и справка":"Інші інструменти й довідка"}</summary>
    <div className="network-buttons"><button type="button" onClick={exportModel}>{ru?"Сохранить схему":"Зберегти схему"}</button>
     <button type="button" onClick={()=>file.current?.click()}>{ru?"Открыть JSON":"Відкрити JSON"}</button>
     <input ref={file} hidden type="file" accept=".json,application/json" onChange={async e=>{
      const f=e.target.files?.[0];if(!f)return;
      try{
       if(f.size>lineArchiveByteLimit)throw Error("file-limit:320kB");
       const text = await f.text();
       const saved = JSON.parse(text);
       if (saved?.schemaVersion === 1 || saved?.schemaVersion === 2 || saved?.schemaVersion === 3) {
        calculateCircuit(text);
        setEditorSeed(text);
        setEditorRevision(value => value+1);
        return;
       }
       const archive = readLineArchive(text);
       edit(archive.model,false,archive.layout,archive.detached,archive.empty,archive.ink,archive.inkLinks,archive.circuit,false,!!archive.pointMounted);
       if (archive.circuit) {
        setEditorSeed(archive.circuit);
        setEditorRevision(value=>value+1);
       }
       setSelection(null);
      }catch(error){setActionError(networkError(String(error),language));}finally{e.target.value="";}
     }}/><a href={localePath(language,"/interactive/transmission-line-reference/")}>{ru?"Справка":"Довідка"}</a></div>
    <p><strong>{ru?"Как распространяются волны":"Як поширюються хвилі"}</strong></p>
    <p>{ru?"Напряжение U = U⁺ + U⁻, ток I = (U⁺ − U⁻) / Z₀. При согласованной нагрузке отражённая волна отсутствует."
     :"Напруга U = U⁺ + U⁻, струм I = (U⁺ − U⁻) / Z₀. За узгодженого навантаження відбита хвиля відсутня."}</p>
   </details>
   <div className="network-workbench-links">{(import.meta.env.PUBLIC_EDUCATION_MODE !== "true" || import.meta.env.PUBLIC_STAGING === "true") &&
     <small>{ru?"MCP — скоро":"MCP — незабаром"}</small>}
    {empty&&<small>{ru?"Добавьте линию":"Додайте лінію"}</small>}
    {busy&&!empty&&<><progress max={1} value={progress} aria-label={ru?"Прогресс расчёта":"Хід розрахунку"}/><button type="button" onClick={cancelCalculation}>{ru?"Отменить расчёт":"Скасувати розрахунок"}</button></>}
    {!busy&&error&&!empty&&<button type="button" onClick={()=>setRetry(value=>value+1)}>{ru?"Повторить расчёт":"Повторити розрахунок"}</button>}</div>
   {actionError&&<p role="alert" className="network-error" data-circuit-diagnostic={actionDiagnostic?.code}
     data-circuit-diagnostic-phase={actionDiagnostic?.phase} data-circuit-diagnostic-confidence={actionDiagnostic?.confidence}>
    {actionError} {actionDiagnostic?.elementIds.length ? <button type="button" onClick={()=>setLocatedDiagnostic(actionDiagnostic)}>
     {ru?"Найти на схеме":"Знайти на схемі"}</button> : null}
   </p>}
  </section>
  <section aria-labelledby={empty ? undefined : "network-measurements-title"}
   aria-label={empty ? (ru ? "Управление опытом" : "Керування дослідом") : undefined} className="network-measurements">
   <header id="network-results" className="network-results-heading" tabIndex={-1}>
    {playback}
    <h2 id="network-measurements-title" className="network-measurements-title" hidden={empty}>{ru?"Измерения":"Вимірювання"}</h2>
   </header>
   {timing}
   {error&&<p role="alert" className="network-error" data-circuit-diagnostic={diagnostic?.code}
     data-circuit-diagnostic-phase={diagnostic?.phase} data-circuit-diagnostic-confidence={diagnostic?.confidence}>
     {error} {diagnostic && diagnostic.elementIds.length > 0 && <button type="button"
       onClick={()=>setLocatedDiagnostic(diagnostic)}>{ru?"Найти на схеме":"Знайти на схемі"}</button>}
   </p>}
   {valid&&isGraphRun(run)&&run.diagnostics.map(item=><p role="status" key={item.code+item.elementIds.join(",")}
     data-circuit-diagnostic={item.code}>{circuitDiagnosticText(item,language)}</p>)}
   {!empty&&!valid&&<p className="network-note">{ru?"Эпюры скрыты до успешного расчёта текущей схемы.":"Епюри приховано до успішного розрахунку поточної схеми."}</p>}
   <div hidden={!valid}>
    <div className="network-result-details">
     <div className="network-observation">
      <div className="network-metrics">
       <strong data-probe-value="U">U = {units(reading.u,"V")}</strong>
       <strong data-probe-value="I">I = {units(reading.i,"A")}</strong>
       <span>{graphDisplay ? (ru?"Вход":"Вхід")+" "+sectionId : ru?"Источник":"Джерело"}: {units(source.u,"V")}</span>
       <span>{graphDisplay ? (ru?"Выход":"Вихід")+" "+sectionId : ru?"Нагрузка":"Навантаження"}: {units(loadPort.u,"V")}</span>
      </div>
      {graphDisplay&&run.config.sections.length>1&&<label>{ru?"Секция":"Секція"} <select value={sectionId} onChange={event=>{
       const section=run.config.sections.find(item=>item.id===event.target.value);
       if(section){setGraphSection(section.id);setProbe(section.lengthM/2);}
      }}>{run.config.sections.map(section=><option key={section.id} value={section.id}>{section.id}</option>)}</select></label>}
      <label className="network-time-slider">
       <span>{ru?"Точка наблюдения":"Точка спостереження"} x = {units(readProbe,"m")}</span>
       <input aria-label={ru?"Точка наблюдения x":"Точка спостереження x"} type="range" min="0" max={L} step={L/1000} value={readProbe} onChange={e=>setProbe(Number(e.target.value))}/>
      </label>
      <label>
       <input type="checkbox" checked={waves} onChange={e=>setWaves(e.target.checked)}/>
       {ru?"Прямая / обратная / сумма":"Пряма / зворотна / сума"}
      </label>
     </div>
     <div className="network-time-plots">
      <div>{plot("t","u")}</div>
      <div>{plot("t","i")}</div>
     </div>
    </div>
   <details className="network-export"><summary>{ru?"Экспорт результатов":"Експорт результатів"}</summary>
    <div className="network-buttons"><button type="button" onClick={()=>exportTrace("json")}>JSON</button>
     <button type="button" onClick={()=>exportTrace("csv")}>CSV</button>
     <button type="button" onClick={()=>{
      const svg=voltagePlot.current?.querySelector("svg");
      if(svg)downloadSvg(svg,"electrotutor-line-voltage.svg");
     }}>SVG · U(x)</button></div>
   </details>
   </div>
  </section>
  </div>
 {navigationDialog}</div></fieldset>;
}
