property ctl : "'/path/to/creator-workflow-dashboard/bin/dashboardctl.sh'" -- set this to your clone
on run
	set svcState to do shell script ctl & " status"
	if svcState is "off" then
		set msg to "داشبورد Creator Studio خاموش است."
		set btns to {"بستن", "روشن کن و باز کن", "روشن کن"}
	else
		set msg to "داشبورد Creator Studio روشن است (localhost:4747)."
		set btns to {"بستن", "خاموش کن", "باز کن"}
	end if
	set r to button returned of (display dialog msg buttons btns default button 3 with title "Creator Studio Dashboard" giving up after 30)
	if r is "روشن کن" then
		do shell script ctl & " on"
		display notification "داشبورد روشن شد" with title "Creator Studio"
	else if r is "روشن کن و باز کن" or r is "باز کن" then
		do shell script ctl & " open"
	else if r is "خاموش کن" then
		do shell script ctl & " off"
		display notification "داشبورد خاموش شد" with title "Creator Studio"
	end if
end run
