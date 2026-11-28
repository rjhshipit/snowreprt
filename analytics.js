// Load the site's published Tag Manager container on the production domain.
if (location.hostname === 'snowreprt.com' || location.hostname === 'www.snowreprt.com') {
  window.dataLayer = window.dataLayer || [];
  window.dataLayer.push({ 'gtm.start': Date.now(), event: 'gtm.js' });

  const script = document.createElement('script');
  script.async = true;
  script.src = 'https://www.googletagmanager.com/gtm.js?id=GTM-N5GXL8HZ';
  document.head.appendChild(script);
}

export function reportEvent(event, values) {
  if (location.hostname === 'snowreprt.com' || location.hostname === 'www.snowreprt.com') {
    window.dataLayer.push({event, ...values});
  }
}

document.addEventListener('click', e=>{
  const anchor=e.target.closest?.('a[href]');
  if(!anchor)return;
  const target=new URL(anchor.href);
  if(target.origin===location.origin && /^\/resorts\/[^/]+\/[^/]+\/snow-report\/$/.test(target.pathname)){
    reportEvent('select_resort',{resort_path:target.pathname,source_path:location.pathname});
  } else if(target.origin!==location.origin && anchor.closest('#operations, #wx-observation')) {
    reportEvent('open_official_report',{resort_path:location.pathname,source_host:target.hostname});
  }
});
