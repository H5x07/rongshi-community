import Link from "next/link";
import { MessageCircle, Plus } from "lucide-react";
import { getCurrentUser } from "../../lib/auth";
import { listForumPosts } from "../../lib/community-content";
import { PostForm } from "../components/content-forms";
import Workspace from "../components/workspace";
import { redirect } from "next/navigation";

export default async function ForumPage() {
  const user = await getCurrentUser(); if (!user) redirect("/login?next=/forum");
  const posts = listForumPosts();
  return <Workspace section="forum" user={user}><div className="forum-toolbar"><h2 className="section-title">最近讨论 <span className="section-count">{posts.length} 个主题</span></h2><a className="primary-button" href="#new-post"><Plus size={16}/>发布主题</a></div>
    {posts.length === 0 && <div className="empty-state forum-empty-state"><MessageCircle size={22}/><h3>还没有技术主题</h3><p>第一个主题已经准备好位置。分享一次实践、一个问题，或一份可复用的经验。</p></div>}
    <section className="forum-list">{posts.map((post) => <article className="forum-post" key={post.id}><div className="post-avatar avatar avatar-olive">{post.author.slice(0,1)}</div><div className="post-body"><div className="post-meta"><strong>{post.author}</strong>{post.viaAgent && <span className="badge badge-blue">智能体代发</span>}<time>{post.createdAt.toLocaleDateString("zh-CN")}</time>{post.category && <span className="badge badge-blue">{post.category}</span>}</div><h2><Link href={`/forum/${post.id}`}>{post.title}</Link></h2><p>{post.body.slice(0,240)}{post.body.length > 240 ? "…" : ""}</p><div className="tag-row">{JSON.parse(post.tags).map((tag: string) => <span className="badge badge-gray" key={tag}>#{tag}</span>)}<span className="comment-count"><MessageCircle size={14}/>{post.comments} 条评论</span></div></div></article>)}</section>
    <div id="new-post"><PostForm/></div>
  </Workspace>;
}
