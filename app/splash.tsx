import styles from './splash.module.css';

export default function AppSplash() {
  return <main className={styles.splash} aria-label="Anime Tracker">
    <div className={styles.content} role="status" aria-live="polite">
      <div className={styles.logoWrap}>
        <img className={styles.logo} src="/icon-192.png" srcSet="/icon-192.png 1x, /icon-512.png 2x"
          width={112} height={112} alt="" fetchPriority="high" />
      </div>
      <h1>Anime Tracker</h1>
      <p>Loading your watchlist…</p>
      <span className={styles.progress} aria-hidden="true"><span /></span>
    </div>
  </main>;
}
