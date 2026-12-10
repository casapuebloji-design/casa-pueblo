-- התראה ללקוחות על חידוש במדריך לפורטל (ראו CLAUDE.md, "המדריך לפורטל").
-- מחליפים את הטקסט בשורה המסומנת, ומריצים פעם אחת אחרי שהגרסה החדשה עלתה לאתר
-- (דרך כלי ה־Supabase של הסשן, או: node scripts/pgq.js scripts/guide-notification.sql).
-- ההתראה נכנסת לראש רשימת ההתראות של כל פרויקט פעיל, כלא־נקראה, ולחיצה עליה פותחת את המדריך.
update public.projects
set data = jsonb_set(
      data,
      '{notifications}',
      jsonb_build_array(jsonb_build_object(
        'id', 'n' || (extract(epoch from clock_timestamp()) * 1000)::bigint,
        'text', 'חדש בפורטל: <מה נוסף ואיפה הכפתור>. ההסבר המלא במדריך לפורטל.', -- <== להחליף
        'when', to_char(now() at time zone 'Asia/Jerusalem', 'YYYY-MM-DD HH24:MI'),
        'read', false,
        'link', 'help'
      )) || coalesce(data -> 'notifications', '[]'::jsonb)
    ),
    version = version + 1,
    updated_at = now()
where not archived
returning name, version;
