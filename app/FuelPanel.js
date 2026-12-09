'use client';
import { useEffect, useRef } from 'react';
import { mountFuelPanel } from './fuel-panel';

// Isolated from existing state; parent remains the sole owner of workload/athlete settings.
export default function FuelPanel(props) {
  const root=useRef(null), panel=useRef(null);
  useEffect(()=>{
    panel.current=mountFuelPanel(root.current,props);
    return ()=>{panel.current?.destroy();panel.current=null;};
  },[]);
  useEffect(()=>{panel.current?.update(props);});
  return <div ref={root}/>;
}
