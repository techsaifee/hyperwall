export const ONLINE_GENRES = [
    { key: 'any', label: 'Any (All Genres)', categories: '100', query: '' },
    { key: 'nature', label: 'Nature & Landscapes', categories: '100', query: 'nature' },
    { key: 'minimal', label: 'Minimal', categories: '100', query: 'minimalism' },
    { key: 'abstract', label: 'Abstract', categories: '100', query: 'abstract' },
    { key: 'space', label: 'Space & Sci-Fi', categories: '100', query: 'space' },
    { key: 'dark', label: 'Dark / AMOLED', categories: '100', query: 'dark' },
    { key: 'architecture', label: 'Architecture', categories: '100', query: 'architecture' },
    { key: 'city', label: 'City & Cyberpunk', categories: '100', query: 'city' },
    { key: 'cars', label: 'Cars & Vehicles', categories: '100', query: 'car' },
    { key: 'anime', label: 'Anime', categories: '010', query: '' },
    { key: 'gaming', label: 'Gaming', categories: '100', query: 'gaming' },
    { key: 'custom', label: 'Custom Keyword', categories: '100', query: '' },
];

export const ONLINE_GENRE_MAP = Object.fromEntries(
    ONLINE_GENRES.map(genre => [genre.key, genre])
);

export function getGenreInfo(key) {
    return ONLINE_GENRE_MAP[key] || ONLINE_GENRE_MAP.any;
}
