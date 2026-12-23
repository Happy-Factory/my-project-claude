import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ProfilePage from '../../src/components/profile-page/profile-page';
import type { UserProfile } from '../../src/models/user-profile';

const baseProfile: UserProfile = {
  id: 'u_1',
  displayName: 'Taro Yamada',
  username: 'taro',
  avatarUrl: 'https://example.com/avatar.png',
  bio: '週末はキャンプ用品を探しています。',
  email: 'taro.yamada.very.long.address@example-company.co.jp',
  location: '東京都',
  websiteUrl: 'https://example.com/taro',
  joinedAt: '2024-04-15T09:00:00Z',
  stats: { orders: 1234, reviews: 56, wishlist: 7 },
};

const renderPage = (overrides: Partial<UserProfile> = {}, onEdit?: () => void) =>
  render(<ProfilePage profile={{ ...baseProfile, ...overrides }} onEdit={onEdit} />);

describe('ProfilePage', () => {
  it('名前を見出しとして、ユーザー名と自己紹介を表示する', () => {
    renderPage();

    expect(screen.getByRole('heading', { level: 1, name: 'Taro Yamada' })).toBeInTheDocument();
    expect(screen.getByText('@taro')).toBeInTheDocument();
    expect(screen.getByText('週末はキャンプ用品を探しています。')).toBeInTheDocument();
  });

  it('省略表示されても、ユーザー名の全体を title で確認できる', () => {
    renderPage({ username: 'taro_yamada_official_account' });

    expect(screen.getByText('@taro_yamada_official_account')).toHaveAttribute(
      'title',
      '@taro_yamada_official_account',
    );
  });

  it('アバター画像に代替テキストを付ける', () => {
    renderPage();

    expect(screen.getByRole('img', { name: 'Taro Yamadaのプロフィール画像' })).toHaveAttribute(
      'src',
      'https://example.com/avatar.png',
    );
  });

  it('アバター画像がないときはイニシャルを表示する', () => {
    renderPage({ avatarUrl: undefined });

    expect(screen.getByRole('img', { name: 'Taro Yamadaのプロフィール画像' })).toHaveTextContent(
      'TY',
    );
  });

  it('購入実績を桁区切りで表示する', () => {
    renderPage();

    const stats = screen.getByRole('list', { name: '購入実績' });
    expect(within(stats).getByText('1,234')).toBeInTheDocument();
    expect(within(stats).getByText('注文')).toBeInTheDocument();
    expect(within(stats).getByText('56')).toBeInTheDocument();
    expect(within(stats).getByText('7')).toBeInTheDocument();
  });

  it('連絡先と登録日を表示する', () => {
    renderPage();

    expect(screen.getByText(baseProfile.email as string)).toBeInTheDocument();
    expect(screen.getByText('東京都')).toBeInTheDocument();
    expect(screen.getByText('2024年4月')).toBeInTheDocument();
  });

  it('Web サイトは別タブで安全に開く', () => {
    renderPage();

    const link = screen.getByRole('link', { name: 'https://example.com/taro' });
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it.each(['javascript:alert(document.cookie)', 'data:text/html,<script>alert(1)</script>'])(
    'Web サイトが http / https 以外のときはリンクにも文字列にも出さない: %s',
    (websiteUrl) => {
      renderPage({ websiteUrl });

      expect(screen.queryByRole('link')).not.toBeInTheDocument();
      expect(screen.queryByText('Web サイト')).not.toBeInTheDocument();
      expect(screen.queryByText(websiteUrl)).not.toBeInTheDocument();
    },
  );

  it.each(['javascript:alert(1)', 'data:image/svg+xml,<svg onload=alert(1)>'])(
    'アバター画像が http / https 以外のときはイニシャルを表示する: %s',
    (avatarUrl) => {
      renderPage({ avatarUrl });

      const avatar = screen.getByRole('img', { name: 'Taro Yamadaのプロフィール画像' });
      expect(avatar).not.toHaveAttribute('src');
      expect(avatar).toHaveTextContent('TY');
    },
  );

  it('未登録の項目は表示しない', () => {
    renderPage({ bio: undefined, email: undefined, location: undefined, websiteUrl: undefined });

    expect(screen.queryByText('メールアドレス')).not.toBeInTheDocument();
    expect(screen.queryByText('所在地')).not.toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('登録日が不正なときは登録日の行を出さない', () => {
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    renderPage({ joinedAt: 'broken' });

    expect(screen.queryByText('登録日')).not.toBeInTheDocument();
    jest.restoreAllMocks();
  });

  it('onEdit があるときだけ編集ボタンを出し、押すと呼び出す', async () => {
    const onEdit = jest.fn();
    renderPage({}, onEdit);

    await userEvent.click(screen.getByRole('button', { name: 'プロフィールを編集' }));
    expect(onEdit).toHaveBeenCalledTimes(1);
  });

  it('onEdit がないときは編集ボタンを出さない', () => {
    renderPage();

    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});

// jsdom does not apply media queries, so the responsive contract is guarded at the stylesheet
// level; the actual rendering is checked in a real browser at mobile and desktop widths.
describe('ProfilePage styles', () => {
  const css = readFileSync(
    join(__dirname, '../../src/components/profile-page/profile-page.module.css'),
    'utf8',
  );

  it('モバイルファーストで、幅を広げる方向にだけブレークポイントを置く', () => {
    expect(css).toMatch(/@media \(min-width: \d+px\)/);
    expect(css).not.toMatch(/@media[^{]*max-width/);
  });

  it('ユーザー名は折り返さず 1 行に収め、はみ出た分は省略記号で表示する', () => {
    const rule = css.match(/\.username \{[^}]*\}/)?.[0] ?? '';
    expect(rule).toMatch(/white-space: nowrap/);
    expect(rule).toMatch(/overflow: hidden/);
    expect(rule).toMatch(/text-overflow: ellipsis/);
  });

  it('長いメールアドレスや URL で横にはみ出さない', () => {
    expect(css).toMatch(/overflow-wrap: anywhere/);
  });
});
