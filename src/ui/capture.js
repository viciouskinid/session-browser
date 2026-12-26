'use strict';
// v79: the Capture site bar and size warning at the top of the Downloads tab.
const siteWarn = w => { $('#sitewarn').hidden = !w; if (w) { $('#sitewarn').firstElementChild.textContent = w.text; $('#siteagain').hidden = !w.again; } };
sb.on('site-warn', siteWarn);
// v75: a capture that runs while the page is used
const siteCap = on => { $('#sitecap').hidden = !on; };
sb.on('site-cap', siteCap);
sb.invoke('site:state').then(r => { if (r.ok) siteCap(r.value); });
$('#sitefinish').onclick = () => sb.invoke('site:finish');
$('#sitecancel').onclick = () => sb.invoke('site:cancel');
$('#siteagain').onclick = async () => { const r = await sb.invoke('site:again'); if (!r.ok) say(r.error); };
$('#sitewarnx').onclick = () => siteWarn(null);
