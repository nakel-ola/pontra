// Picks the window's view: ?view=popover | onboarding | settings.
const view = new URLSearchParams(location.search).get('view') ?? 'popover'
document.body.classList.add(`view-${view}`)
document.title = { popover: 'Pontra', onboarding: 'Welcome to Pontra', settings: 'Pontra Settings' }[view] ?? 'Pontra'
await import(`./${['popover', 'onboarding', 'settings'].includes(view) ? view : 'popover'}.js`)
