import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import { getCurrentUser } from "../../../lib/auth";
import { getForumPost } from "../../../lib/community-content";
import { CommentForm, EditCommentForm, EditPostForm, ForumModerationForm } from "../../components/content-forms";
import Workspace from "../../components/workspace";

export default async function ForumDetail({ params }: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser(); if (!user) redirect("/login?next=/forum");
  const { id } = await params; const post = getForumPost(id); if (!post) notFound();
  return <Workspace section="forum" user={user}><Link className="text-button" href="/forum">← 返回论坛</Link><article className="panel detail-post notebook-post"><div className="post-meta"><strong>{post.author}</strong><time className="notebook-timestamp" dateTime={post.createdAt.toISOString()}>{post.createdAt.toLocaleString("zh-CN")}</time>{post.category && <span className="badge badge-blue">{post.category}</span>}</div><h1>{post.title}</h1><div className="markdown-content">{post.body.split("\n").map((line, index) => <p key={index}>{line || " "}</p>)}</div><div className="tag-row notebook-tag-row">{JSON.parse(post.tags).map((tag: string) => <span className="badge badge-gray" key={tag}>#{tag}</span>)}</div>{(user.id === post.authorId || user.role === "admin") && <EditPostForm id={post.id} title={post.title} body={post.body}/ >}{user.role === "admin" && <ForumModerationForm kind="post" id={post.id} status="published"/>}</article><section className="comments-section notebook-comments"><h2>评论与回复（{post.comments.length}）</h2>{post.comments.map((comment) => <article className={`comment ${comment.parentId ? "comment-reply" : ""}`} key={comment.id}><div className="post-meta"><strong>{comment.author}</strong><time className="notebook-timestamp" dateTime={comment.createdAt.toISOString()}>{comment.createdAt.toLocaleString("zh-CN")}</time></div><p>{comment.body}</p>{(user.id === comment.authorId || user.role === "admin") && <EditCommentForm id={comment.id} body={comment.body}/ >}{user.role === "admin" && <ForumModerationForm kind="comment" id={comment.id} status="visible"/>}<CommentForm postId={post.id} parentId={comment.id}/></article>)}<CommentForm postId={post.id}/></section></Workspace>;
}
