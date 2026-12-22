import { FaLinkedin } from "react-icons/fa";
import styles from "./page.module.css";

export default function Home() {
  return (
    <main className={styles.page}>
      <h1 className={styles.name}>Johnny Olszewski</h1>
      <p className={styles.soon}>Coming soon</p>
      <a
        className={styles.link}
        href="https://www.linkedin.com/in/johnny-olszewski-m/"
        target="_blank"
        rel="noopener noreferrer"
        aria-label="Johnny Olszewski on LinkedIn"
      >
        <FaLinkedin aria-hidden="true" />
      </a>
      <div className={styles.leaves} aria-hidden="true" />
      <div className={`${styles.leaves} ${styles.right}`} aria-hidden="true" />
    </main>
  );
}
