import { useEffect, useMemo, useRef, useState } from "react";
import {
  Search,
  CircleHelp,
  NotebookPen,
  RotateCcw,
  X,
  BookOpen,
  ListChecks,
  History,
  ArrowRight,
} from "lucide-react";
import { loadBin, preserve, store } from "./store";
import { toast, modal } from "./feedback.js";
import { discard, recoverBatch } from "./recovery.js";
import { MathText } from "./Documents";
import { types } from "./model";
import "./discover.css";

export function useArchive(scope, db, setDb, open) {
  const lock = useRef(false);
  const current = useRef(db);
  current.current = db;
  async function change(update) {
    if (lock.current || db !== current.current) return;
    lock.current = true;
    try {
      const bin = await loadBin(scope);
      const result = update(bin);
      if (!result || current.current !== db) return;
      const [next, entries, message] = result;
      await preserve(scope, db, message + "前");
      await store(scope, next, entries);
      if (current.current !== db) return;
      setDb(next);
      open("");
      toast(message, "success", {
        db: next,
        run: async () => {
          if (next !== current.current) return;
          await store(scope, db, bin);
          if (next === current.current) setDb(db);
        },
      });
    } catch (e) {
      toast("回收站操作失败，请检查本机存储。" + e.message);
    } finally {
      lock.current = false;
    }
  }
  return {
    archive(items, note) {
      return change((bin) => {
        const [next, entry] = discard(db, items, note);
        while (bin.some((x) => x.time === entry.time)) entry.time++;
        return [next, [entry, ...bin], "已移入回收站"];
      });
    },
    async purgeItem(entry) {
      if (
        !(await modal(
          "清除回收记录",
          "清除「" +
            (entry.title || "未命名") +
            "」后将无法从回收站恢复。已有备份不受影响。",
          "清除",
          "danger",
        ))
      )
        return;
      return change((bin) => [
        { ...db },
        bin.filter((x) => x.time !== entry.time),
        "已清除回收记录",
      ]);
    },
    restoreItem(entry) {
      return change((bin) => {
        const result = recoverBatch(db, bin, entry.time);
        if (!result)
          return toast("已有相同 ID 的内容，已保留当前版本和回收站副本。");
        return [...result, "已恢复到当前空间"];
      });
    },
  };
}

function Trash({ scope, restoreItem, purgeItem }) {
  const [entries, set] = useState(null);
  useEffect(() => {
    loadBin(scope)
      .then(set)
      .catch(() => toast("读取回收站失败"));
  }, [scope]);
  return (
    <>
      <p>
        仅保存在这台设备的当前空间。恢复题目会带回作答、收藏和关联练习，混合练习需等所有题目恢复。
      </p>
      {!entries ? (
        <p>正在读取…</p>
      ) : !entries.length ? (
        <p className="foundEmpty">回收站为空</p>
      ) : (
        entries.map((entry) => (
          <div className="line found" key={entry.time}>
            <div className="grow">
              <strong>{entry.title || "未命名"}</strong>
              <br />
              <small>
                {entry.questions
                  ? entry.questions.length + " 道题"
                  : "手写笔记"}{" "}
                · {new Date(entry.time).toLocaleString()}
              </small>
            </div>
            <button onClick={() => purgeItem(entry)}>清除</button>
            <button className="soft" onClick={() => restoreItem(entry)}>
              <RotateCcw size={16} />
              恢复
            </button>
          </div>
        ))
      )}
    </>
  );
}

export function Entry({ open, phone }) {
  return (
    <>
      <button
        aria-label="全局搜索"
        className="findButton"
        onClick={() => open("find")}
      >
        <Search size={18} />
        <span>搜索题目与笔记</span>
      </button>
      {!phone && <button title="使用指南" onClick={() => open("guide")}>
        <CircleHelp />
      </button>}
    </>
  );
}

export function Welcome({ scope, open, db }) {
  const key = "studyflow.welcome." + scope;
  const [hidden, hide] = useState(
    () =>
      !!localStorage.getItem(key) ||
      (!!db.logs.length && !scope.endsWith("demo")),
  );
  if (hidden) return null;
  function close() {
    hide(true);
    localStorage.setItem(key, "1");
  }
  return (
    <section className="welcome">
      <BookOpen size={30} />
      <div className="grow">
        <strong>从第一份试卷开始</strong>
        <small>导入文档 · 核对题目 · 开始练习</small>
      </div>
      <button
        className="primary"
        onClick={() => {
          close();
          open("guide");
        }}
      >
        快速上手 <ArrowRight size={16} />
      </button>
      <button aria-label="收起引导" onClick={close}>
        <X size={17} />
      </button>
    </section>
  );
}

function Guide({ open, go, db, start }) {
  return (
    <>
      {[
        [
          BookOpen,
          "导入自己的题库",
          "选择 Word 或 PDF。先查看「异常」和「待核对」，对照原卷修正选项与答案。",
        ],
        [
          ListChecks,
          "练习与批注",
          "点开题库开始练习。手指左右滑动切题，手写笔在草稿区书写。",
        ],
        [
          History,
          "复习与找回",
          "回到首页继续上次练习，在错题中复习。误删后点「撤销」，或去我的题库打开回收站。",
        ],
      ].map(([Icon, title, desc]) => (
        <div className="line found" key={title}>
          <Icon />
          <div>
            <strong>{title}</strong>
            <p>{desc}</p>
          </div>
        </div>
      ))}
      <div className="line wrap">
        <button className="primary" onClick={() => open("import")}>
          选择试卷
        </button>
        {!!db.questions.length && (
          <button
            className="soft"
            onClick={() => start(db.questions.slice(0, 3), 0, {})}
          >
            试练前 {Math.min(db.questions.length, 3)} 题
          </button>
        )}
        <button
          onClick={() => {
            open("");
            go(1);
          }}
        >
          浏览题库
        </button>
      </div>
    </>
  );
}

function Find({ db, open, start }) {
  const [term, set] = useState("");
  const [filter, choose] = useState("全部");
  const [limit, more] = useState(30);
  const index = useMemo(() => {
    const subjects = new Map(db.subjects.map((s) => [s.id, s.name]));
    const stars = new Set(db.stars);
    const questions = db.questions.map((q) => ({
      q,
      star: stars.has(q.id),
      label: [subjects.get(q.subject), q.folder, q.chapter, types[q.type]]
        .filter(Boolean)
        .join(" · "),
      text: [q.text, ...q.opts, q.answer, q.why].join(" "),
    }));
    return [
      ...questions,
      ...(db.notebooks || []).map((n) => ({
        n,
        label: "笔记 · " + n.tags,
        text: [n.title, n.text].join(" "),
      })),
    ].map((x) => ({ ...x, key: (x.label + " " + x.text).toLowerCase() }));
  }, [db]);
  const words = term.trim().toLowerCase().split(/\s+/);
  const results = index.filter(
    (x) =>
      (filter === "全部" ||
        (filter === "收藏" ? x.star : filter === "笔记" ? x.n : x.q)) &&
      words.every((w) => x.key.includes(w)),
  );
  const list = results.filter((x) => x.q).map((x) => x.q);
  return (
    <>
      <input
        autoFocus
        type="search"
        placeholder="科目、章节、题干、选项、答案、解析或笔记"
        value={term}
        onChange={(e) => {
          set(e.target.value);
          more(30);
        }}
      />
      <div className="line wrap">
        {["全部", "题目", "收藏", "笔记"].map((f) => (
          <button
            key={f}
            className={filter === f ? "soft" : ""}
            aria-pressed={f === filter}
            onClick={() => {
              choose(f);
              more(30);
            }}
          >
            {f}
          </button>
        ))}
        <small>{results.length} 条结果</small>
        <div className="grow" />
        {!!list.length && (
          <button className="primary" onClick={() => open("setup", { list })}>
            练习匹配题目 ({list.length})
          </button>
        )}
      </div>
      {!results.length && (
        <p className="foundEmpty">当前空间没有匹配内容，试试更短的关键词。</p>
      )}
      <div className="foundList">
        {results.slice(0, limit).map(({ q, n, label }) => (
          <button
            className="found"
            key={q ? "q" + q.id : "n" + n.id}
            onClick={() =>
              q ? start([q], 0, {}) : open("notebook", { noteId: n.id })
            }
          >
            {q ? <BookOpen /> : <NotebookPen />}
            <div className="grow">
              <small>{label}</small>
              <div className="foundTitle">
                {q ? <MathText text={q.text} passive /> : n.title}
              </div>
            </div>
            <ArrowRight size={16} />
          </button>
        ))}
        {results.length > limit && (
          <button onClick={() => more(limit + 30)}>加载更多</button>
        )}
      </div>
    </>
  );
}

export function Discover({ name, ...api }) {
  return name === "trash" ? (
    <Trash {...api} />
  ) : name === "guide" ? (
    <Guide {...api} />
  ) : (
    <Find {...api} />
  );
}
