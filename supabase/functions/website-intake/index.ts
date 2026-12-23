import { handleEnquiry } from './handler.ts'

Deno.serve(request=>handleEnquiry(request,name=>Deno.env.get(name)))
