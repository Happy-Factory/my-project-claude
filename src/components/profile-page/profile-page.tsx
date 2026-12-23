import { useId, type ReactNode } from 'react';
import type { UserProfile } from '../../models/user-profile';
import { formatCount, formatJoinedDate, getInitials } from '../../utils/format';
import { toSafeHttpUrl } from '../../utils/safe-url';
import styles from './profile-page.module.css';

export interface ProfilePageProps {
  profile: UserProfile;
  /** Only passed for the signed-in user's own profile; its absence hides the edit button. */
  onEdit?: () => void;
}

interface DetailRow {
  label: string;
  value: ReactNode;
}

export default function ProfilePage({ profile, onEdit }: ProfilePageProps) {
  const titleId = useId();
  const statsId = useId();
  const detailsId = useId();
  const avatarLabel = `${profile.displayName}のプロフィール画像`;
  const joined = formatJoinedDate(profile.joinedAt);
  const avatarUrl = toSafeHttpUrl(profile.avatarUrl);
  const websiteUrl = toSafeHttpUrl(profile.websiteUrl);

  const stats = [
    { label: '注文', value: profile.stats.orders },
    { label: 'レビュー', value: profile.stats.reviews },
    { label: 'お気に入り', value: profile.stats.wishlist },
  ];

  const optionalRows: (DetailRow | null)[] = [
    profile.email ? { label: 'メールアドレス', value: profile.email } : null,
    profile.location ? { label: '所在地', value: profile.location } : null,
    websiteUrl
      ? {
          label: 'Web サイト',
          value: (
            <a href={websiteUrl} target="_blank" rel="noopener noreferrer">
              {websiteUrl}
            </a>
          ),
        }
      : null,
    joined ? { label: '登録日', value: joined } : null,
  ];
  const details = optionalRows.filter((row): row is DetailRow => row !== null);

  return (
    <main className={styles.page} aria-labelledby={titleId}>
      <section className={`${styles.card} ${styles.summary}`}>
        {avatarUrl ? (
          <img className={styles.avatar} src={avatarUrl} alt={avatarLabel} />
        ) : (
          <div className={styles.avatar} role="img" aria-label={avatarLabel}>
            {getInitials(profile.displayName)}
          </div>
        )}
        <h1 id={titleId} className={styles.name}>
          {profile.displayName}
        </h1>
        <p className={styles.username} title={`@${profile.username}`}>
          @{profile.username}
        </p>
        {profile.bio && <p className={styles.bio}>{profile.bio}</p>}
        {onEdit && (
          <button type="button" className={styles.editButton} onClick={onEdit}>
            プロフィールを編集
          </button>
        )}
      </section>

      <div className={styles.content}>
        <section className={styles.card}>
          <h2 id={statsId} className={styles.sectionTitle}>
            購入実績
          </h2>
          <ul className={styles.stats} aria-labelledby={statsId}>
            {stats.map((stat) => (
              <li key={stat.label} className={styles.stat}>
                <span className={styles.statValue}>{formatCount(stat.value)}</span>
                <span className={styles.statLabel}>{stat.label}</span>
              </li>
            ))}
          </ul>
        </section>

        {details.length > 0 && (
          <section className={styles.card} aria-labelledby={detailsId}>
            <h2 id={detailsId} className={styles.sectionTitle}>
              基本情報
            </h2>
            <dl className={styles.details}>
              {details.map((row) => (
                <div key={row.label} className={styles.detailRow}>
                  <dt>{row.label}</dt>
                  <dd>{row.value}</dd>
                </div>
              ))}
            </dl>
          </section>
        )}
      </div>
    </main>
  );
}
