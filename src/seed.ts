import { day } from './model.ts'
import type { Data, Item, Kind, Note, Project } from './model.ts'

export function sampleData():Data {
  const note=(author:string,text:string,minutes:number):Note=>({
    author,text,time:new Date(Date.now()-minutes*60000).toISOString(),
  })
  const completed=['Kickoff','Brief approval','Asset collection','Concept review','First draft','Team review','Client review','Revisions','Final checks']
  function project(mark:number,title:string,client:string,type:string,status:string,owner:string,
    finish:number,count:number,total:number,next:string,offset:number,assignee:string):Project {
    const remaining=[next,'Client sign-off','Delivery','Launch review','Handover','Final report']
    return {id:'p'+mark,mark,title,client,type,status,date:day(finish),owner,
      milestones:Array.from({length:total},(_,i)=>({
        id:'m'+mark+'-'+i, title:i<count?completed[i]:remaining[i-count], owner:i===count?assignee:owner,
        date:day(i<count?i-count-4:Math.round(offset+(finish-offset)*(i-count)/Math.max(1,total-count-1))),done:i<count,
      })),
      notes:[],
    }
  }
  const projects=[
    project(0,'Orbit Website','Orbit','Development','On track','maya',7,6,8,'Homepage approval',0,'alex'),
    project(1,'Forma Socials','Forma','Social media','In review','sam',9,4,5,'Calendar review',1,'sam'),
    project(2,'Luma Mobile App','Luma','Development','At risk','alex',12,2,5,'API integration',-1,'maya'),
    project(3,'Layers Branding','Layers','Design','On track','maya',16,3,5,'Brand guidelines',2,'alex'),
    project(4,'Acme Dashboard','Acme','Development','On track','alex',21,1,4,'Dashboard wireframes',4,'maya'),
    project(5,'Northwind Launch','Northwind','Marketing','In review','sam',24,5,6,'Approve launch copy',6,'sam'),
    project(6,'Studio Booking','Studio North','Development','On track','maya',28,3,8,'Calendar sync',8,'alex'),
    project(7,'Cove Stories','Cove','Social media','On track','sam',30,1,5,'Photography plan',9,'sam'),
  ]
  projects[0].notes=[
    note('maya','The revised homepage is ready. Can we check the mobile navigation before approval?',138),
    note('alex','I’ve adjusted the menu spacing and tested it on a small screen.',12),
  ]
  projects[1].notes=[note('sam','I added the two product reels to next week’s schedule.',47)]
  projects[2].notes=[note('maya','Waiting for the staging credentials from Luma. I’ll follow up today.',84)]
  projects[3].notes=[note('alex','The new wordmark and color samples are ready for review.',195)]
  const items:Item[]=[]
  function add(kind:Kind,title:string,client:string,owner:string,status:string,offset:number,detail:string,description:string,amount?:number){
    items.push({id:String(1042-items.length),kind,title,client,owner,status,date:day(offset),detail,description,amount,notes:[]})
  }
  add('ticket','Checkout page not loading','Orbit','rae','Open',0,'High','The checkout stops after the shipping address step on mobile.')
  add('ticket','Update business hours','Forma','rae','In progress',1,'Normal','Please change the Saturday closing time to 5 pm.')
  add('ticket','Unable to reset password','Luma','rae','Open',0,'High','The password reset link takes me back to the sign-in page.')
  add('ticket','Missing newsletter image','Cove','rae','Waiting',2,'Low','The banner is missing from our latest newsletter preview.')
  add('ticket','Connect a new domain','Acme','rae','Open',3,'Normal','We need help moving our public site to a new domain.')
  add('ticket','Export contact list','Layers','rae','Resolved',-2,'Low','Please send instructions for exporting contacts.')
  add('campaign','Summer collection','Forma','sam','Running',4,'Instagram','Publish the launch reel and collection carousel.')
  add('campaign','Product onboarding','Luma','alex','Scheduled',6,'Email','Introduce the updated booking flow to existing users.')
  add('campaign','New workspace launch','Layers','maya','Draft',13,'LinkedIn','Prepare three posts and a short walkthrough.')
  const leads=[
    ['Nora Lee','Website redesign','I’d like a quote for a new restaurant website.'],
    ['Raj Silva','Social media','We need a content plan for our product launch.'],
    ['Emi Park','E-commerce','Can your team build a store with international shipping?'],
    ['Anna Miles','Mobile app','We are looking for a partner for a booking app.'],
    ['Arun Patel','Branding','Please share your process for refreshing an existing brand.'],
    ['Sofia Diaz','Marketing','Could we arrange a call to discuss email campaigns?'],
    ['Leo Dean','Web development','Our organization needs an accessible member portal.'],
    ['Jane Wu','Website support','Do you offer monthly website maintenance?'],
    ['Nila Mendis','Advertising','We would like help with paid social campaigns.'],
    ['Hana Lim','Product design','We need a design review for a new product.'],
    ['Omar Khan','Development','Could you integrate our inventory system with our site?'],
    ['Alex Garcia','Photography','Could you help coordinate a product shoot?'],
    ['Ash Bell','Content strategy','Please send more information about your services.'],
  ]
  leads.forEach(([name,service,message],i)=>add('lead',service,name,i%2?'rae':'maya',i===12?'Contacted':'New',-Math.floor(i/3),name.split(' ')[0].toLowerCase()+'@example.com',message))
  const contacts=items.filter(i=>i.kind==='lead')
  Object.assign(contacts[0],{location:'Colombo 03',company:'Fern Table',leadSource:'Referral',owner:'',
    phone:'+1 202 555 0138',followUp:day()})
  Object.assign(contacts[1],{location:'Galle',leadSource:'Trade show',owner:'lia',followUp:day(1)})
  Object.assign(contacts[3],{location:'Kandy',leadSource:'Phone call',owner:'',followUp:day(-1)})
  const receipts:Data['receipts']={}
  for(const lead of contacts.filter(i=>!i.leadSource)){
    receipts[lead.id]={source:'Contact form',submissionId:'demo-'+lead.id,receivedAt:lead.date+'T08:30:00Z',
      marketingConsent:false,noticeVersion:'Demo'}
  }
  add('invoice','Website build','Orbit','finn','Issued',5,'INV-1084','Second development installment.',185000)
  add('invoice','Monthly retainer','Forma','finn','Issued',-3,'INV-1083','Follow up with accounts payable.',85000)
  add('invoice','App prototype','Luma','finn','Issued',9,'INV-1082','Approved design work.',124000)
  add('invoice','Brand strategy','Layers','finn','Paid',-5,'INV-1081','Settled by bank transfer.',95000)
  add('subscription','Website maintenance','Cove','finn','Payment failed',-1,'Monthly','Renewal declined. Request an updated payment method.',12500)
  add('subscription','Hosting','Orbit','finn','Active',14,'Monthly','Managed website hosting.',6500)
  for(const item of items.filter(i=>i.amount!==undefined)){
    item.currency='LKR'
    item.entries=[]
    if(item.status==='Paid')item.entries.push({id:'receipt',type:'Payment',date:item.date,postedAt:item.date,
      actor:'finn',amount:item.amount!,method:'Bank transfer'})
    if(item.status==='Payment failed')item.entries.push({id:'issue',type:'Failure',date:item.date,postedAt:item.date,
      actor:'finn',amount:0,reason:'Renewal declined'})
  }
  return {created:day(),projects,items,receipts,people:[
    {id:'admin',name:'Hansaka',role:'Admin',color:'blue'},
    {id:'maya',name:'Maya Chen',role:'Manager',color:'purple'},
    {id:'alex',name:'Alex Morgan',role:'Team',color:'teal'},
    {id:'sam',name:'Sam Rivera',role:'Team',color:'orange'},
    {id:'rae',name:'Rae Wilson',role:'Support',color:'pink'},
    {id:'finn',name:'Finn Silva',role:'Finance',color:'blue'},
    {id:'lia',name:'Lia Perera',role:'Marketing',color:'orange'},
  ]}
}
