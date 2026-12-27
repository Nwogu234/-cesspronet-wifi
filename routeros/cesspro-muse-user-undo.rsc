# Undo cesspro-muse-user.rsc: removes only the "muse" user and the "cesspro-muse" group. Touches nothing else.
# Scripts or schedulers Muse made stay; list them first with: /system script print where owner="muse"
# Paste from "{" to "}" as one piece.
{
/user remove [find where name="muse"]
/user group remove [find where name="cesspro-muse"]
:put ("left (both must be 0): user " . [:len [/user find where name="muse"]] . ", group " . [:len [/user group find where name="cesspro-muse"]])
}
