#!/usr/bin/env python3
"""Register conversion rules without manufacturing live signals or launch thresholds."""
import argparse,csv,json,pathlib
ROOT=pathlib.Path(__file__).resolve().parents[2]
# Verified rules: 1..3 available; >=1 rounded percent; positive savings;
# booked copy says "this week". Other thresholds/windows remain unset.
def definitions():
    specs=[
      ('limited_availability','Limited Availability','ScarcityBadge','available_room_count','mews_availability','count',1,3,None,None,0,0,1,'Only {count} rooms left',None,'Current stay/category availability; never infer inventory from room counts.'),
      ('high_demand','High Demand','HotBadge','confirmed_booking_count','verified_reservations','count',None,None,None,None,1,0,1,'In high demand',None,'Confirmed bookings in an explicitly configured lookback; no random or synthetic values.'),
      ('guest_favourite','Guest Favourite','FavoriteBadge','verified_mean_rating','verified_reviews','rating_5',None,None,None,None,0,1,1,'Guest favourite',None,'Normalize verified review ratings to five-point scale; require minimum sample count.'),
      ('currently_viewing','Currently Viewing','ViewersNudge','distinct_active_sessions','verified_analytics','count',None,None,None,None,1,0,1,'{count} people are viewing this stay',None,'Distinct active sessions for the same property, room category and stay criteria; exclude the current session and demo traffic.'),
      ('recently_booked','Recently Booked','ViewersNudge','confirmed_booking_count','verified_reservations','count',None,None,None,10080,1,0,1,'Booked {count} times this week',None,'Rolling seven-day verified booking count; wording must reflect any changed window.'),
      ('high_demand_banner','High Demand Banner','UrgencyBanner','confirmed_booking_count','verified_reservations','count',None,None,None,None,1,0,1,'High demand for your dates.',None,'Verified demand for the selected stay dates; no unverified cancellation or fee claims.'),
      ('savings_percentage','Savings Percentage','SavingsBadge','rounded_savings_percentage','verified_rate_comparison','percent',1,None,None,None,0,0,1,None,None,'Rounded percentage from a comparable, eligible price baseline; positive savings only.'),
      ('savings_amount','Savings Amount','SavingsLine','savings_amount_minor','verified_rate_comparison','minor_currency',1,None,None,None,0,0,1,'Save {amount}',None,'Positive savings in quote-currency minor units, comparable stay, party, conditions and currency.'),
      ('hold_timer','Hold Timer','HoldTimer','hold_seconds_remaining','verified_inventory_hold','seconds',1,None,None,None,0,0,0,None,None,'Actual active inventory hold expiry; elapsed or unverified holds never display. No synthetic countdown.')
    ]
    out=[]
    for i,(key,label,component,metric,source,unit,lo,hi,samples,window,need_window,need_samples,need_threshold,title,body,definition) in enumerate(specs,1):
        out.append(dict(trigger_key=key,portal_name=label,component_name=component,metric=metric,source_kind=source,unit=unit,threshold_min=lo,threshold_max=hi,minimum_sample_count=samples,lookback_minutes=window,max_age_seconds=None,requires_lookback=need_window,requires_min_samples=need_samples,requires_threshold=need_threshold,enabled=0,priority=i*10,title=title,description=body,definition=definition))
    return out
def main():
    p=argparse.ArgumentParser();p.add_argument('catalog',type=pathlib.Path);p.add_argument('output',type=pathlib.Path);a=p.parse_args()
    m=json.loads((ROOT/'seeds/reference-data-manifest-v8.json').read_text());m['version']=9
    entries={e['table']:e for e in m['reference_tables']}
    entries['sys_urgency_triggers']=dict(table='sys_urgency_triggers',scope='global',initialization_stage='after_database_schema_created',seed_requirement='required',seed_definition_status='complete',user_facing=True,key_columns=['trigger_key'],records=definitions(),purpose='System conversion-signal rule definitions and safe defaults.',source_evidence='src/components/booking/conversion.tsx, src/lib/roomCardPills.ts, src/i18n.ts, original changes ccd80edf, 4f1e8343, 3188e141; approved owner discussion.',review_note='All newly configured rules default disabled; unspecified thresholds remain NULL. Source contracts are implementation requirements, not evidence that live feeds exist.')
    tables=list(csv.DictReader((a.catalog/'tables.csv').open()));columns=list(csv.DictReader((a.catalog/'columns.csv').open()))
    for name,source_rows,key in [('sys_schema_tables',tables,lambda r:(r['table'],)),('sys_schema_fields',columns,lambda r:(r['table'],r['column']))]:
        existing={((r['table_name'],) if name=='sys_schema_tables' else (r['table_name'],r['field_name'])):r for r in entries[name]['records']}
        rows=[];orders={}
        for r in source_rows:
            t=r['table'];old=existing.get(key(r),{})
            if name=='sys_schema_tables':rows.append(dict(table_name=t,display_name=old.get('display_name',t.replace('_',' ').title()),description=r['purpose']))
            else:
                k=r['column'];orders[t]=orders.get(t,0)+10
                rows.append(dict(table_name=t,field_name=k,label=old.get('label',k.replace('_',' ').title()),description=r['definition'],tooltip=old.get('tooltip'),sort_order=orders[t]))
        entries[name]['records']=rows
        entries[name]['source_evidence']='Generated from v12 schema catalog.'
    m['reference_tables']=list(entries.values())
    a.output.write_text(json.dumps(m,indent=2,ensure_ascii=False)+'\n')
    print('Urgency definitions',len(entries['sys_urgency_triggers']['records']),'system rows',sum(len(e['records']) for e in entries.values() if e['scope']=='global'))
if __name__=='__main__':main()
