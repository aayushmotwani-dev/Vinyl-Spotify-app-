const {chromium} = require('playwright-core')
;(async()=>{
 const b=await chromium.launch({executablePath:process.env.CHROME,args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']})
 try {
  const page=await b.newPage({viewport:{width:1440,height:1000},reducedMotion:'reduce'})
  page.on('pageerror', e=>console.error(e.message))
  page.on('console', m=>{if(m.type()==='error') console.log(m.text().slice(0,180))})
  await page.goto('http://127.0.0.1:5173/')
  await page.waitForSelector('.stage.ready',{timeout:60000})
  await page.getByText('Try it without Spotify').click()
  await page.waitForSelector('.tag')
  await page.waitForSelector('.stage.ready',{timeout:60000})
  const decks=['retro','classic','transparent','neon','cyberpunk','field','jaipur']
  for(const id of decks){
   await page.evaluate(async id=>{await window.probe.setDeck(id)},id)
   for(const [width,height] of [[1440,1000],[390,844]]){
    await page.setViewportSize({width,height})
    const data=await page.evaluate(async()=>{
     const p=window.probe
     for(let i=0;i<3;i++) await new Promise(requestAnimationFrame)
     const coords={}
     for(const [name,m] of p.moving){
      if(!/^(Speed|Start$|Volume|Lamp|Shuffle|Lever|Wear|Next|Previous|Needlelight)/.test(name)) continue
      const pt=m.group.getWorldPosition(m.home.clone());pt.y+=.06;pt.project(p.camera)
      const r=p.canvas.getBoundingClientRect()
      const x=Math.round(r.left+(pt.x+1)*r.width/2),y=Math.round(r.top+(1-pt.y)*r.height/2)
      const hit=p.partAt(new PointerEvent('pointermove',{clientX:x,clientY:y,pointerType:'touch'}))
      const el=document.elementFromPoint(x,y)
      const direct=p.ray({clientX:x,clientY:y}).intersectObjects([p.arm,p.record,p.platter,p.deck],true)[0]?.object.userData.part
      coords[name]=[x,y,hit,el===p.canvas?'canvas':el?.tagName,direct]
     }
     return coords
    })
    console.log(id,width,JSON.stringify(data))
    await page.screenshot({path:'proof/'+id+'-'+width+'.png'})
   }
  }
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
