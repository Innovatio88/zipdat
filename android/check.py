# Drives the real app on an emulator: photo + MP3 -> video -> Save, then checks the saved file. The test build differs only in allowing this.
import base64, json, subprocess, time, urllib.request, websocket
sh = lambda *a: subprocess.run(["adb", *a], check=True, capture_output=True, text=True).stdout
sh("install", "-r", "zipdat-debug.apk"); sh("logcat", "-c"); sh("shell", "am", "start", "-W", "-n", "com.rr.zipdat/.MainActivity"); time.sleep(12)
pid = sh("shell", "pidof", "com.rr.zipdat").strip(); sh("forward", "tcp:9222", f"localabstract:webview_devtools_remote_{pid}")
page = [p for p in json.load(urllib.request.urlopen("http://127.0.0.1:9222/json")) if "appassets" in p["url"]][0]
ws = websocket.create_connection(page["webSocketDebuggerUrl"], timeout=280, suppress_origin=True); n = 0
def js(code):
    global n; n += 1
    ws.send(json.dumps({"id": n, "method": "Runtime.evaluate", "params": {"expression": f"(async()=>{{{code}}})()", "awaitPromise": True, "returnByValue": True, "userGesture": True}}))
    while True:
        r = json.loads(ws.recv())
        if r.get("id") == n:
            if "exceptionDetails" in r["result"]: raise SystemExit("PAGE ERROR " + json.dumps(r["result"])[:800])
            return r["result"]["result"].get("value")
try:
    print("page:", js("return document.title + ' | encoder ' + ('VideoEncoder' in window) + ' | bridge ' + !!window.ZipdatAndroid + ' | APK button hidden ' + document.getElementById('apk').hidden + ' | ' + navigator.userAgent"))
    mp3 = base64.b64encode(open("tone.mp3", "rb").read()).decode()
    print("made:", js("""const $=i=>document.getElementById(i),nap=t=>new Promise(r=>setTimeout(r,t)),give=(id,f)=>{const t=new DataTransfer();t.items.add(f);$(id).files=t.files;$(id).dispatchEvent(new Event('change'))};
      const c=document.createElement('canvas');c.width=c.height=800;const g=c.getContext('2d');g.fillStyle='#D02020';g.fillRect(0,0,800,800);
      give('photo',new File([await new Promise(r=>c.toBlob(r,'image/jpeg'))],'p.jpg',{type:'image/jpeg'}));
      give('audio',new File([Uint8Array.from(atob('""" + mp3 + """'),x=>x.charCodeAt(0))],'tone.mp3',{type:'audio/mpeg'}));
      for(let i=0;i<100&&$('go').disabled;i++)await nap(100);$('go').click();
      for(let i=0;i<2400&&$('done').hidden&&$('msg').hidden;i++)await nap(100);
      if($('done').hidden)return 'FAILED '+$('msg').textContent;
      $('save').click();await nap(3000);return $('info').textContent+' | '+$('save').textContent+' | '+$('log').textContent"""))
finally:
    open("screen.png", "wb").write(subprocess.run(["adb", "exec-out", "screencap", "-p"], capture_output=True).stdout)
    open("logcat.txt", "w").write(sh("logcat", "-d"))
sh("pull", "/sdcard/Movies/Zipdat/tone.mp4", "tone.mp4")
info = json.loads(subprocess.run(["ffprobe", "-v", "error", "-show_streams", "-show_format", "-of", "json", "tone.mp4"], check=True, capture_output=True, text=True).stdout)
print("saved file:", [(s["codec_name"], s.get("width"), s.get("height"), s["duration"]) for s in info["streams"]])
bad = subprocess.run(["ffmpeg", "-v", "error", "-i", "tone.mp4", "-f", "null", "-"], capture_output=True, text=True).stderr
print("full decode errors:", bad[:500] or "none"); assert abs(float(info["format"]["duration"]) - 25) < .4 and not bad
print("CHECK PASSED")
