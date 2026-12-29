import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import ProfilePage from './components/profile-page/profile-page';
import type { UserProfile } from './models/user-profile';

// Sample data until the profile API exists; long email/URL values exercise the mobile wrapping.
const sampleProfile: UserProfile = {
  id: 'u_1',
  displayName: '山田 太郎',
  username: 'taro_yamada_official_account',
  bio: '週末はキャンプ用品とコーヒー器具を探しています。レビューは写真付きで書くようにしています。',
  email: 'taro.yamada.very.long.address@example-company.co.jp',
  location: '東京都渋谷区',
  websiteUrl: 'https://example.com/users/taro_yamada/wishlist/camping-gear-2026',
  joinedAt: '2024-04-15T09:00:00Z',
  stats: { orders: 1234, reviews: 56, wishlist: 789 },
};

const container = document.getElementById('root');
if (!container) {
  throw new Error('[main] #root element not found in index.html; the app cannot mount');
}

createRoot(container).render(
  <StrictMode>
    <ProfilePage profile={sampleProfile} onEdit={() => console.log('onEdit clicked')} />
  </StrictMode>,
);
