const menuButton = document.querySelector('.menu-toggle');
const navigation = document.querySelector('#main-nav');

menuButton?.addEventListener('click', () => {
  const isOpen = menuButton.getAttribute('aria-expanded') === 'true';
  menuButton.setAttribute('aria-expanded', String(!isOpen));
  navigation?.classList.toggle('open', !isOpen);
});

navigation?.querySelectorAll('a').forEach((link) => {
  link.addEventListener('click', () => {
    navigation.classList.remove('open');
    menuButton?.setAttribute('aria-expanded', 'false');
  });
});

const supabaseConfig = window.SUPABASE_CONFIG;
const supabase = window.supabase?.createClient(supabaseConfig?.url, supabaseConfig?.publishableKey);

function showRecords(container, records, renderRecord) {
  if (!container || records.length === 0) return;
  container.replaceChildren(...records.map(renderRecord));
}

function showLoadError(container) {
  if (!container) return;
  const message = document.createElement('p');
  message.className = 'muted';
  message.textContent = 'Konten belum dapat dimuat. Silakan coba kembali nanti.';
  container.replaceChildren(message);
}

function createCard(title, description, date) {
  const card = document.createElement('article');
  card.className = 'empty-card';
  const heading = document.createElement('h3');
  heading.textContent = title;
  const text = document.createElement('p');
  text.textContent = description || '';
  card.append(heading, text);
  if (date) {
    const time = document.createElement('time');
    time.dateTime = date;
    time.textContent = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium' }).format(new Date(date));
    card.append(time);
  }
  return card;
}

async function loadPublicContent() {
  if (!supabase) return;

  const [newsResult, eventsResult] = await Promise.all([
    supabase.from('news').select('title, summary, slug, published_at').eq('status', 'published').lte('published_at', new Date().toISOString()).order('published_at', { ascending: false }).limit(3),
    supabase.from('events').select('title, description, slug, starts_at').in('status', ['upcoming', 'ongoing']).gte('starts_at', new Date().toISOString()).order('starts_at').limit(3)
  ]);

  const newsContainer = document.querySelector('#berita .content-list');
  const eventsContainer = document.querySelector('#kegiatan .content-list');

  if (newsResult.error) showLoadError(newsContainer);
  else if (newsResult.data?.length) showRecords(newsContainer, newsResult.data, (item) => createCard(item.title, item.summary, item.published_at));

  if (eventsResult.error) showLoadError(eventsContainer);
  else if (eventsResult.data?.length) showRecords(eventsContainer, eventsResult.data, (item) => createCard(item.title, item.description, item.starts_at));
}

loadPublicContent().catch(() => {
  showLoadError(document.querySelector('#berita .content-list'));
  showLoadError(document.querySelector('#kegiatan .content-list'));
});
