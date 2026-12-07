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

function showRecords(container, records, emptyTitle, emptyDescription, renderRecord) {
  if (!container || records.length === 0) return;
  container.replaceChildren(...records.map(renderRecord));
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

  if (!newsResult.error) {
    const container = document.querySelector('#berita .empty-card')?.parentElement;
    showRecords(container, newsResult.data || [], 'Belum ada publikasi', '', (item) => createCard(item.title, item.summary, item.published_at));
  }
  if (!eventsResult.error) {
    const container = document.querySelector('#kegiatan .empty-card')?.parentElement;
    showRecords(container, eventsResult.data || [], 'Belum ada agenda', '', (item) => createCard(item.title, item.description, item.starts_at));
  }
}

loadPublicContent().catch(() => {});
