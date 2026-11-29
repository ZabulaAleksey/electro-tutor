import {simulateNetwork,type Network} from "./network";
import {GraphSimulationError,simulateGraphNetwork,type GraphNetwork} from "./graph-network";
import {legacyTransientDiagnostic} from "../circuit/diagnostic";

const worker=self as unknown as {postMessage:(message:unknown,transfer?:Transferable[])=>void};
self.onmessage=({data:{id,config,reportDevices}}:MessageEvent<{id:number;config:Network|GraphNetwork;reportDevices?:boolean}>)=>{
 let last=-Infinity;
 try{
  const progress=(fraction:number)=>{
   const now=performance.now();
   if(now-last<60)return;
   last=now;
   worker.postMessage({id,progress:fraction});
  };
  const options={reportDevices,progress};
  const run="kind" in config ? simulateGraphNetwork(config,options) : simulateNetwork(config,options);
  postRun({id,run},run);
 }catch(error){
  const message={id,error:error instanceof Error?error.message:String(error)};
  if(error instanceof GraphSimulationError){
   const details={...message,diagnostic:error.diagnostic,partialRun:error.partialRun};
   if(error.partialRun)postRun(details,error.partialRun);
   else worker.postMessage(details);
  }else worker.postMessage({...message,diagnostic:legacyTransientDiagnostic(error,"integration")});
 }
};

function postRun(message:unknown,run:Pick<import("./network").WaveRun,"ports"|"deviceEnergy"|"inputVoltage"|"distributedFields">){
 const buffers=new Set<Transferable>();
 for(const {times,values} of [...run.ports,run.deviceEnergy,...(run.inputVoltage?[run.inputVoltage]:[])]){
  if(times instanceof Float64Array)buffers.add(times.buffer);
  if(values instanceof Float64Array)buffers.add(values.buffer);
 }
 for(const field of run.distributedFields??[])if(field){
  buffers.add(field.times.buffer);
  buffers.add(field.voltages.buffer);
  buffers.add(field.currents.buffer);
 }
 worker.postMessage(message,[...buffers]);
}
