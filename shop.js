(() => {
  'use strict';

  const portable = window.PICKNSTEAL_PORTABLE === true;
  const offlineFile = portable && location.protocol === 'file:';
  const catalogMarker = document.querySelector('meta[name="picknsteal-catalog"]');
  const catalogUrl = resolveCatalogUrl();
  let loadingCatalog = false;
  let lastCatalog = '';
  let picks = window.PICKS;
  let byId = new Map(picks.map(pick => [pick.id, pick]));
  const get = id => document.getElementById(id);
  const catalog = get('catalog');
  const cardTemplate = catalog.querySelector('article').cloneNode(true);
  const imageVariants = new Map();
  const subtitles = new Map();
  for (const card of catalog.querySelectorAll('article')) {
    const image = card.querySelector('img');
    imageVariants.set(new URL(image.getAttribute('src'), location.href).href, image.srcset);
    subtitles.set(card.dataset.id, card.querySelector('.card-info > p').textContent);
  }
  const product = get('product');
  const story = get('story');
  const price = new Intl.NumberFormat('en-IN', {
    style: 'currency', currency: 'INR', minimumFractionDigits: 0, maximumFractionDigits: 2
  });
  const savedKey = 'picknsteal-saved-v1';
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  let saved = readSaved();
  let filter = 'All picks';
  let detail = null;
  let returnTarget = null;
  let storyTrigger = null;
  let toastTimeout;
  let storyIndex = 0;
  let playing = false;
  let elapsed = 0;
  let frame = 0;
  let lastFrame = null;
  let startTouch = null;
  const duration = 7000;
  let edit = picks.slice(0, 3);
  let meters = Array.from(story.querySelectorAll('.story-meter span'));
  const storyImage = get('story-image');
  let previousFrame = null;
  let fadeStarted = null;
  let currentStoryId = null;
  const revealed = new Set();
  const observer = 'IntersectionObserver' in window ? new IntersectionObserver(entries => {
    let stagger = 0;
    for (const entry of entries) {
      const card = entry.target;
      if (!entry.isIntersecting || card.hidden || !card.isConnected) continue;
      observer.unobserve(card);
      const key = JSON.stringify([filter, card.dataset.id]);
      if (revealed.has(key)) continue;
      revealed.add(key);
      if (reduced.matches || !card.animate || card.matches(':focus-within')) continue;
      card.animate([
        {opacity: .25, transform: 'translateY(22px) scale(.975)'},
        {opacity: 1, transform: 'none'}
      ], {duration: 460, delay: Math.min(stagger++, 3) * 65, fill: 'backwards', easing: 'cubic-bezier(.19,.78,.24,1)'});
    }
  }, {threshold: .06}) : null;

  const board = document.querySelector('.artboard');
  const snapshot = board.querySelector('.snapshot');
  const tiltEnabled = matchMedia('(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)');
  let tiltFrame = 0;
  let pointerX = 0;
  let pointerY = 0;
  function resetTilt() {
    cancelAnimationFrame(tiltFrame);
    tiltFrame = 0;
    snapshot.style.removeProperty('--tilt-x');
    snapshot.style.removeProperty('--tilt-y');
  }
  board.addEventListener('pointermove', event => {
    if (!tiltEnabled.matches || event.pointerType === 'touch') return;
    pointerX = event.clientX;
    pointerY = event.clientY;
    if (tiltFrame) return;
    tiltFrame = requestAnimationFrame(() => {
      tiltFrame = 0;
      const rect = board.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      snapshot.style.setProperty('--tilt-x', ((.5 - (pointerY - rect.top) / rect.height) * 11).toFixed(2) + 'deg');
      snapshot.style.setProperty('--tilt-y', (((pointerX - rect.left) / rect.width - .5) * 15).toFixed(2) + 'deg');
    });
  }, {passive: true});
  board.addEventListener('pointerleave', resetTilt);
  tiltEnabled.addEventListener('change', resetTilt);

  function readSaved() {
    try {
      const ids = JSON.parse(localStorage.getItem(savedKey) || '[]');
      return new Set(Array.isArray(ids) ? ids.filter(id => typeof id === 'string') : []);
    } catch {
      return new Set();
    }
  }

  function notify(message) {
    const toast = get('toast');
    const host = product.open ? product : document.body;
    if (toast.parentNode !== host) host.append(toast);
    clearTimeout(toastTimeout);
    toast.textContent = message;
    toast.classList.add('show');
    toastTimeout = setTimeout(() => toast.classList.remove('show'), 2200);
  }

  function refreshCatalog() {
    let count = 0;
    for (const card of catalog.querySelectorAll('article[data-id]')) {
      const item = byId.get(card.dataset.id);
      const matches = item && (filter === 'All picks' ||
        (filter === 'Saved' ? saved.has(item.id) : item.category === filter));
      card.hidden = !matches;
      if (matches) {
        count++;
        if (!revealed.has(JSON.stringify([filter, item.id]))) observer?.observe(card);
      } else observer?.unobserve(card);
    }
    get('count').textContent = count + (count === 1 ? ' find' : ' finds');
    const savedCount = picks.filter(item => saved.has(item.id)).length;
    get('saved-count').textContent = savedCount;
    get('saved-nav').setAttribute('aria-label', 'Saved picks (' + savedCount + ')');
    get('saved-nav').setAttribute('aria-pressed', String(filter === 'Saved'));
    get('empty').hidden = count > 0;
    get('empty').querySelector('h3').textContent = picks.length ? 'Your saved shelf is empty.' : 'The next edit is on its way.';
    get('empty').querySelector('p').textContent = picks.length ? 'Tap the heart on a find to keep it here.' : 'New products will appear here.';
    get('empty').querySelector('button').hidden = !picks.length;
    for (const button of document.querySelectorAll('[data-filter]')) {
      const selected = button.dataset.filter === filter;
      button.classList.toggle('active', selected);
      button.setAttribute('aria-pressed', String(selected));
    }
    for (const button of document.querySelectorAll('[data-save]')) {
      const item = byId.get(button.dataset.save);
      if (!item) continue;
      const active = saved.has(item.id);
      button.classList.toggle('is-saved', active);
      button.setAttribute('aria-pressed', String(active));
      button.setAttribute('aria-label', (active ? 'Unsave ' : 'Save ') + item.name);
    }
  }

  function setFilter(next) {
    filter = next;
    const headingText = get('catalog-title').firstChild;
    if (headingText?.nodeType === Node.TEXT_NODE) {
      headingText.nodeValue = next === 'Saved' ? 'Saved finds' : 'The collection';
    }
    refreshCatalog();
  }

  function toggleSave(id) {
    if (!byId.has(id)) return;
    const wasSaved = saved.has(id);
    if (wasSaved) saved.delete(id);
    else saved.add(id);
    try { localStorage.setItem(savedKey, JSON.stringify([...saved])); }
    catch { /* Keep the current visit functional when browser storage is unavailable. */ }
    refreshCatalog();
    notify(wasSaved ? 'Removed from saved picks' : 'Added to saved picks');
    if (filter === 'Saved' && !product.open && wasSaved) {
      const next = catalog.querySelector('article:not([hidden]) [data-save]') ||
        get('empty').querySelector('button');
      next?.focus({preventScroll: true});
    }
  }

  function setImage(element, pick, size) {
    element.alt = pick.alt;
    element.sizes = size;
    const variants = imageVariants.get(new URL(pick.image, location.href).href);
    if (variants) element.srcset = variants;
    else element.removeAttribute('srcset');
    element.src = pick.image;
  }

  function resolveCatalogUrl() {
    if (!['https:', 'http:'].includes(location.protocol)) return null;
    if (!catalogMarker) return portable ? null : new URL('/api/catalog', location.href);
    const configured = catalogMarker.content.trim();
    if (!configured) return null;
    try {
      const url = new URL(configured, document.baseURI);
      if (url.username || url.password || url.hash) return null;
      if (url.origin === location.origin || url.protocol === 'https:') return url;
    } catch { /* An invalid publishing configuration leaves the bundled products available. */ }
    return null;
  }

  function normalizeItem(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const string = key => typeof raw[key] === 'string' ? raw[key].trim() : '';
    const id = string('id');
    const name = string('name');
    const image = string('image');
    const amount = typeof raw.price === 'number' ? raw.price :
      (typeof raw.price === 'string' && raw.price.trim() ? Number(raw.price) : NaN);
    if (!/^[a-z0-9][a-z0-9_-]{0,79}$/.test(id) || !name || !image || !Number.isFinite(amount) || amount < 0) return null;
    try {
      // A Pages repository is hosted under /<repo>/; its media paths are relative to the feed.
      const imageBase = catalogMarker ? new URL('.', catalogUrl) : new URL('.', location.href);
      const path = catalogMarker && /^\/(media|assets)\//.test(image) ? image.slice(1) : image;
      const source = new URL(path, imageBase);
      if (source.origin !== imageBase.origin || source.username || source.password ||
          !['http:', 'https:'].includes(source.protocol)) return null;
      if (catalogMarker && !source.pathname.startsWith(imageBase.pathname)) return null;
      const listing = string('listingUrl');
      const url = listing ? new URL(listing) : null;
      if (url && (url.protocol !== 'https:' || url.username || url.password || url.port ||
          !/(^|\.)(meesho\.com|meesho\.in|msho\.in)$/.test(url.hostname))) return null;
      return {id, name, image: source.href, price: amount, listingUrl: url?.href || '', category: string('category') || 'Other',
        color: string('color'), alt: string('alt') || name, description: string('description'),
        note: string('note'), subtitle: string('subtitle')};
    } catch {
      return null;
    }
  }

  function makeCard(item, mixed) {
    const card = cardTemplate.cloneNode(true);
    for (const key of ['id', 'category', 'color', 'price', 'description', 'note', 'listingUrl']) {
      card.dataset[key] = item[key];
    }
    const url = '#pick/' + encodeURIComponent(item.id);
    const photo = card.querySelector('.card-photo');
    photo.className = 'card-photo';
    const link = photo.querySelector('a');
    link.href = url;
    link.setAttribute('aria-label', 'View ' + item.name);
    const image = photo.querySelector('img');
    setImage(image, item, image.sizes);
    card.querySelector('.card-category').textContent = item.category;
    const title = card.querySelector('h3 a');
    title.href = url;
    title.textContent = item.name;
    card.querySelector('.card-price').textContent = price.format(item.price) +
      (mixed && !item.listingUrl ? ' · Sample' : '');
    const original = window.PICKS.find(pick => pick.id === item.id && pick.name === item.name && pick.color === item.color);
    const subtitle = card.querySelector('.card-info > p');
    subtitle.textContent = item.subtitle || (original && subtitles.get(item.id)) || item.color;
    subtitle.hidden = !subtitle.textContent;
    card.querySelector('[data-save]').dataset.save = item.id;
    return card;
  }

  function updateShowcase(categories) {
    const item = picks[0];
    document.querySelector('.artboard').hidden = !item;
    document.querySelector('.feature-strip').hidden = !item;
    for (const button of document.querySelectorAll('[data-story]')) button.hidden = !item;
    if (item) {
      const snapshot = document.querySelector('.snapshot');
      snapshot.href = '#pick/' + encodeURIComponent(item.id);
      snapshot.setAttribute('aria-label', 'See ' + item.name + ', ' + price.format(item.price));
      snapshot.querySelector('strong').textContent = item.name;
      snapshot.querySelector('.snap-price').textContent = price.format(item.price);
      const heroImage = snapshot.querySelector('img');
      setImage(heroImage, item, heroImage.sizes);
    }
    const ribbon = document.querySelector('.ribbon');
    if (!ribbon) return;
    ribbon.hidden = !item;
    if (!item) return;
    const messages = [...categories.slice(0, 2), 'The reel edit'];
    if (picks.every(pick => pick.price < 500)) messages.splice(1, 0, 'Under ₹500');
    const ribbonItems = [...ribbon.querySelectorAll('.ribbon-item')];
    ribbonItems.forEach((node, i) => {
      node.replaceChildren(node.querySelector('b'), ' ' + messages[i % messages.length]);
      node.setAttribute('aria-hidden', String(i >= messages.length));
    });
  }

  function installCatalog(items) {
    const oldStoryId = edit[storyIndex]?.id;
    const returnCardId = returnTarget?.closest('#catalog article')?.dataset.id;
    const focused = document.activeElement;
    const focusedCard = focused?.closest('#catalog article');
    const focusedFilter = focused?.closest('.filters button');
    picks = items;
    byId = new Map(items.map(item => [item.id, item]));
    edit = items.slice(0, 3);
    meters = edit.map(() => document.createElement('span'));
    story.querySelector('.story-meter').replaceChildren(...meters);
    const categories = [...new Set(items.map(item => item.category))];
    const sampleCount = items.filter(item => !item.listingUrl).length;
    const mixed = sampleCount > 0 && sampleCount < items.length;
    observer?.disconnect();
    catalog.replaceChildren(...items.map(item => makeCard(item, mixed)));
    if (returnCardId) returnTarget = Array.from(catalog.children)
      .find(card => card.dataset.id === returnCardId)?.querySelector('.card-photo a');
    const filters = document.querySelector('.filters');
    const labels = ['All picks', ...categories];
    filters.replaceChildren(...labels.map(name => {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = name;
      button.dataset.filter = name;
      return button;
    }));
    filters.hidden = items.length === 0;
    setFilter(filter === 'Saved' || labels.includes(filter) ? filter : 'All picks');
    document.querySelector('.catalog-meta > span:last-child').textContent =
      sampleCount && !mixed ? 'Sample prices in INR' : 'Prices in INR';
    document.querySelector('.foot > p').textContent = sampleCount
      ? (mixed ? 'Includes sample products and prices' : 'Sample storefront · Illustrative products and prices')
      : 'Independent storefront · Shop on Meesho';
    updateShowcase(categories);
    window.pickNstealCatalog = items;
    window.dispatchEvent(new CustomEvent('picknsteal:catalog',{detail:items}));
    if (story.open) {
      if (edit.length) {
        const index = edit.findIndex(item => item.id === oldStoryId);
        showSlide(Math.max(0, index), index >= 0 ? elapsed : 0);
      } else closeStory();
    }
    syncProduct();
    if (focusedCard) {
      const card = Array.from(catalog.children).find(node => node.dataset.id === focusedCard.dataset.id);
      const selector = focused.matches('[data-save]') ? '[data-save]' : 'a';
      restoreFocus(card?.querySelector(selector));
    } else if (focusedFilter) {
      restoreFocus(Array.from(filters.children).find(button => button.dataset.filter === focusedFilter.dataset.filter));
    }
  }

  async function loadCatalog() {
    if (!catalogUrl || loadingCatalog || document.hidden) return;
    loadingCatalog = true;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12000);
    try {
      const response = await fetch(catalogUrl, {
        cache: 'no-store', credentials: catalogMarker ? 'omit' : 'same-origin',
        redirect: 'error', signal: controller.signal
      });
      if (!response.ok) return;
      const result = await response.json();
      if (!Array.isArray(result?.products)) return;
      const items = result.products.map(normalizeItem);
      if (items.some(item => !item) || new Set(items.map(item => item.id)).size !== items.length) return;
      const nextCatalog = JSON.stringify(items);
      if (nextCatalog === lastCatalog) return;
      installCatalog(items);
      lastCatalog = nextCatalog;
    } catch { /* Keep the last valid catalog during a temporary publishing or connection error. */ }
    finally {
      clearTimeout(timeout);
      loadingCatalog = false;
    }
  }

  function hashPick() {
    if (!location.hash.startsWith('#pick/')) return null;
    try {
      const id = decodeURIComponent(location.hash.slice(6));
      const replacements = {'pillow-bag':'spidey-mask-backpack','checkmate-mug':'spidey-mask-mug','mushroom-glow':'web-glow-lamp'};
      return byId.get(id) || byId.get(replacements[id]);
    }
    catch { return null; }
  }

  function restoreFocus(target) {
    if (target?.isConnected && !target.closest('[hidden], dialog:not([open])')) {
      target.focus({preventScroll: true});
    } else {
      const heading = get('catalog-title');
      heading.tabIndex = -1;
      heading.focus({preventScroll: true});
    }
  }

  function lockPage() {
    document.documentElement.classList.toggle('dialog-open', story.open || product.open);
  }

  function syncProduct() {
    const item = hashPick();
    if (!item) {
      if (product.open) {
        product.close();
        restoreFocus(returnTarget);
      }
      detail = null;
      lockPage();
      return;
    }
    if (detail === item && product.open) return;
    if (story.open) closeStory(false);
    detail = item;
    setImage(get('detail-image'), item, '(max-width: 640px) 95vw, 440px');
    get('detail-category').textContent = item.category;
    get('detail-name').textContent = item.name;
    get('detail-price').textContent = price.format(item.price);
    get('detail-color').textContent = item.color;
    get('detail-color').hidden = !item.color;
    get('detail-description').textContent = item.description;
    get('detail-note').textContent = item.note;
    get('detail-note').closest('.style-tip').hidden = !item.note;
    product.querySelector('.save').dataset.save = item.id;
    const market = get('detail-market');
    market.href = item.listingUrl || 'https://www.meesho.com/';
    const marketLabel = item.listingUrl ? 'View on Meesho' : 'Explore Meesho';
    if (market.lastChild?.nodeType === Node.TEXT_NODE) market.lastChild.nodeValue = marketLabel;
    else market.append(marketLabel);
    market.target = '_blank';
    market.rel = 'noopener noreferrer';
    get('detail-disclosure').textContent = item.listingUrl
      ? 'Check the current price and availability on Meesho.'
      : 'Sample price. This demo opens the Meesho homepage.';
    get('share-fallback').hidden = true;
    get('share').hidden = offlineFile && !item.listingUrl;
    refreshCatalog();
    if (!product.open) product.showModal();
    lockPage();
  }

  function openProduct(item, trigger) {
    returnTarget = trigger;
    if (story.open) closeStory(false);
    const hash = '#pick/' + encodeURIComponent(item.id);
    if (location.hash !== hash) {
      history.pushState({picknstealProduct: item.id}, '', hash);
    }
    syncProduct();
  }

  function closeProduct() {
    if (detail && history.state?.picknstealProduct === detail.id && history.length > 1) {
      history.back();
    } else {
      history.replaceState(null, '', '#finds');
      syncProduct();
      get('finds').scrollIntoView({block: 'start'});
    }
  }

  async function shareProduct() {
    if (!detail) return;
    let url = offlineFile ? detail.listingUrl : location.href;
    if (catalogMarker && catalogUrl) {
      const publicLink = new URL('.', catalogUrl);
      publicLink.hash = '#pick/' + encodeURIComponent(detail.id);
      url = publicLink.href;
    }
    if (!url) return;
    const input = get('share-fallback');
    input.hidden = true;
    try {
      if (navigator.share) {
        await navigator.share({title: detail.name + ' • pickNsteal', url});
        return;
      }
    } catch (error) {
      if (error.name === 'AbortError') return;
    }
    try {
      await navigator.clipboard.writeText(url);
      notify('Product link copied');
    } catch {
      input.value = url;
      input.hidden = false;
      input.focus();
      input.select();
    }
  }

  function controlLabel(button, label) {
    button.setAttribute('aria-label', label);
    button.title = label;
    const labelNode = button.querySelector('[data-label]');
    if (labelNode) labelNode.textContent = label;
    else if (!button.childElementCount) button.textContent = label;
  }

  function showProgress() {
    if (!reduced.matches) storyImage.style.transform = 'scale(' + (1 + .065 * elapsed / duration) + ')';
    if (previousFrame && storyImage.complete) {
      if (fadeStarted === null) fadeStarted = elapsed;
      const fade = Math.min(1, (elapsed - fadeStarted) / 360);
      previousFrame.style.opacity = String(1 - fade);
      if (fade >= 1 || !storyImage.naturalWidth) clearPreviousFrame();
    }
    for (let i = 0; i < meters.length; i++) {
      const fraction = i < storyIndex ? 1 : i === storyIndex ? elapsed / duration : 0;
      meters[i].style.setProperty('--progress', (100 * fraction) + '%');
    }
  }

  function clearPreviousFrame() {
    previousFrame?.remove();
    previousFrame = null;
    fadeStarted = null;
  }

  function showPlaybackState() {
    const button = get('story-pause');
    button.dataset.playing = String(playing);
    controlLabel(button, playing ? 'Pause' : 'Play');
  }

  function scheduleFrame() {
    cancelAnimationFrame(frame);
    lastFrame = null;
    if (story.open && playing && !document.hidden) frame = requestAnimationFrame(tick);
  }

  function tick(now) {
    if (!story.open || !playing || document.hidden) return;
    if (lastFrame !== null) elapsed = Math.min(duration, elapsed + now - lastFrame);
    lastFrame = now;
    showProgress();
    if (elapsed === duration) {
      if (storyIndex < edit.length - 1) showSlide(storyIndex + 1);
      else {
        playing = false;
        showPlaybackState();
      }
      return;
    }
    frame = requestAnimationFrame(tick);
  }

  function showSlide(index, resumeAt = 0) {
    const item = edit[index];
    storyIndex = index;
    elapsed = resumeAt;
    clearPreviousFrame();
    if (currentStoryId && currentStoryId !== item.id && playing && !reduced.matches &&
        !document.hidden && storyImage.complete && storyImage.naturalWidth) {
      previousFrame = storyImage.cloneNode(false);
      previousFrame.removeAttribute('id');
      previousFrame.className = 'story-outgoing';
      previousFrame.alt = '';
      previousFrame.setAttribute('aria-hidden', 'true');
      storyImage.after(previousFrame);
    }
    currentStoryId = item.id;
    storyImage.style.transform = '';
    setImage(storyImage, item, '(max-width: 550px) 100vw, 520px');
    get('story-counter').textContent = (index + 1) + ' / ' + edit.length;
    get('story-title').textContent = item.name;
    get('story-note').textContent = item.note || item.description;
    get('story-cta').setAttribute('href', '#pick/' + encodeURIComponent(item.id));
    get('story-prev').disabled = index === 0;
    const atEnd = index === edit.length - 1;
    get('story-next').dataset.last = String(atEnd);
    controlLabel(get('story-next'), atEnd ? 'Done' : 'Next');
    showProgress();
    showPlaybackState();
    scheduleFrame();
  }

  function openStory(trigger) {
    if (!edit.length) return;
    storyTrigger = trigger;
    playing = !reduced.matches;
    story.showModal();
    lockPage();
    showSlide(0);
  }

  function closeStory(focus = true) {
    playing = false;
    cancelAnimationFrame(frame);
    clearPreviousFrame();
    currentStoryId = null;
    if (story.open) story.close();
    lockPage();
    if (focus) restoreFocus(storyTrigger);
  }

  function nextStory() {
    if (storyIndex >= edit.length - 1) closeStory();
    else showSlide(storyIndex + 1);
  }

  get('story-prev').addEventListener('click', () => {
    if (storyIndex > 0) showSlide(storyIndex - 1);
  });
  get('story-next').addEventListener('click', nextStory);
  get('story-pause').addEventListener('click', () => {
    playing = !playing;
    if (playing && elapsed >= duration) showSlide(0);
    else {
      showPlaybackState();
      scheduleFrame();
    }
  });
  get('story-cta').addEventListener('click', event => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    event.stopPropagation();
    openProduct(edit[storyIndex], storyTrigger);
  });
  story.addEventListener('keydown', event => {
    if (event.key === 'ArrowRight') { event.preventDefault(); nextStory(); }
    if (event.key === 'ArrowLeft' && storyIndex > 0) {
      event.preventDefault();
      showSlide(storyIndex - 1);
    }
  });
  story.addEventListener('touchstart', event => {
    startTouch = event.touches.length === 1 ? event.touches[0] : null;
  }, {passive: true});
  story.addEventListener('touchend', event => {
    if (!startTouch) return;
    const touch = event.changedTouches[0];
    const dx = touch.clientX - startTouch.clientX;
    const dy = touch.clientY - startTouch.clientY;
    startTouch = null;
    if (Math.abs(dx) < 60 || Math.abs(dx) < 1.5 * Math.abs(dy)) return;
    if (dx < 0) nextStory();
    else if (storyIndex > 0) showSlide(storyIndex - 1);
  }, {passive: true});
  document.addEventListener('visibilitychange', scheduleFrame);
  reduced.addEventListener('change', () => {
    if (reduced.matches) {
      clearPreviousFrame();
      storyImage.style.transform = '';
      for (const card of catalog.children) {
        for (const animation of card.getAnimations?.() ?? []) animation.cancel();
      }
    }
    if (story.open && reduced.matches) {
      playing = false;
      showPlaybackState();
      scheduleFrame();
    }
  });

  get('share').addEventListener('click', shareProduct);
  get('saved-nav').addEventListener('click', event => {
    event.preventDefault();
    setFilter('Saved');
    get('finds').scrollIntoView({behavior: reduced.matches ? 'instant' : 'smooth'});
  });
  document.addEventListener('click', event => {
    const target = event.target.closest('a,button');
    if (!target) return;
    if (target.hasAttribute('data-close')) {
      event.preventDefault();
      if (target.closest('dialog') === story) closeStory();
      else closeProduct();
    } else if (target.dataset.save) {
      event.preventDefault();
      toggleSave(target.dataset.save);
    } else if (target.dataset.filter) {
      event.preventDefault();
      setFilter(target.dataset.filter);
    } else if (target.hasAttribute('data-browse')) {
      setFilter('All picks');
    } else if (target.hasAttribute('data-story')) {
      event.preventDefault();
      openStory(target);
    } else if (target.matches('a[href^="#pick/"]') && !event.defaultPrevented &&
        !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) {
      const item = byId.get(decodeURIComponent(target.getAttribute('href').slice(6)));
      if (item) {
        event.preventDefault();
        openProduct(item, target);
      }
    }
  });

  for (const dialog of [story, product]) {
    const dismiss = () => dialog === story ? closeStory() : closeProduct();
    dialog.addEventListener('cancel', event => { event.preventDefault(); dismiss(); });
    dialog.addEventListener('click', event => {
      if (event.target !== dialog) return;
      const rect = dialog.getBoundingClientRect();
      if (event.clientX < rect.left || event.clientX > rect.right ||
          event.clientY < rect.top || event.clientY > rect.bottom) dismiss();
    });
  }
  window.addEventListener('hashchange', syncProduct);
  window.addEventListener('popstate', syncProduct);
  window.addEventListener('storage', event => {
    if (event.key === 'picknsteal-catalog-updated') loadCatalog();
    if (event.key === savedKey || event.key === null) {
      saved = readSaved();
      refreshCatalog();
    }
  });
  if (portable) installCatalog(picks);
  else {
    refreshCatalog();
    syncProduct();
  }
  if (catalogUrl) {
    window.addEventListener('focus', loadCatalog);
    window.addEventListener('pageshow', event => { if (event.persisted) loadCatalog(); });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) loadCatalog(); });
    setInterval(loadCatalog, 60000);
    loadCatalog();
  }
})();
