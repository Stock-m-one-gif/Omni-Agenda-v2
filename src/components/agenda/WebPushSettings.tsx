import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { disableWebPush, enableWebPush, prepareWebPush, queueWebPushTest, type PushState } from "@/lib/web-push";

export function WebPushSettings() {
  const [state,setState]=useState<PushState|"loading">("loading");
  const [busy,setBusy]=useState(false);
  useEffect(()=>{
    let live=true;
    const refresh=()=>{void prepareWebPush().then(s=>{if(live)setState(s);});};
    refresh();
    window.addEventListener("focus",refresh);
    return ()=>{live=false;window.removeEventListener("focus",refresh);};
  },[]);
  const run=async(action:"enable"|"disable"|"test")=>{
    setBusy(true);
    try{
      if(action==="enable"){await enableWebPush();setState("active");toast.success("Background notifications enabled for this device.");}
      else if(action==="disable"){await disableWebPush();setState("ready");toast.success("Background notifications disabled for this device.");}
      else {await queueWebPushTest();toast.success("Test scheduled. You can now close OmniAgenda; allow up to 2 minutes.");}
    }catch(e){toast.error(e instanceof Error?e.message:"Could not configure notifications.");setState(await prepareWebPush());}
    finally{setBusy(false);}
  };
  return <div className="space-y-2 rounded-lg border bg-primary/5 p-3">
    <div className="text-sm font-medium">Background notifications</div>
    <p className="text-xs text-muted-foreground">
      {state==="active"?"Enabled on this device. Alerts can arrive while OmniAgenda is closed."
      :state==="blocked"?"Blocked by your browser. Allow notifications in site settings, then reload."
      :state==="unsupported"?"On iPhone, add OmniAgenda to your Home Screen, then open it there to enable alerts (iOS 16.4+). Other devices require Web Push support."
      :state==="unavailable"?"The background notification service is not available. Your in-app reminders still work."
      :state==="loading"?"Checking device support…":"Enable system alerts on this device, even while you are on another website."}
    </p>
    <div className="flex flex-wrap gap-2">
      {state==="ready"&&<Button type="button" size="sm" disabled={busy} onClick={()=>void run("enable")}>Enable background alerts</Button>}
      {state==="active"&&<>
        <Button type="button" size="sm" disabled={busy} onClick={()=>void run("test")}>Send test in 1 minute</Button>
        <Button type="button" size="sm" variant="outline" disabled={busy} onClick={()=>void run("disable")}>Disable on this device</Button>
      </>}
      {state==="unavailable"&&<Button type="button" size="sm" variant="outline" onClick={()=>void prepareWebPush().then(setState)}>Retry</Button>}
    </div>
  </div>;
}
