/* Collega l'app a Firebase (Auth + Firestore). Espone window.makeFirebaseEnv(cfg). */
(function(){
  function clean(d){ return JSON.parse(JSON.stringify(d)); }
  function wrapDoc(ref){
    return {
      id: ref.id, path: ref.path,
      get: function(){ return ref.get().then(function(s){ return { id:s.id, exists:s.exists, data:function(){ return s.data(); } }; }); },
      set: function(d){ return ref.set(clean(d)); },
      update: function(d){ return ref.update(clean(d)); },
      delete: function(){ return ref.delete(); },
      onSnapshot: function(cb, err){ return ref.onSnapshot(cb, err); }
    };
  }
  function wrapCol(ref){
    return {
      doc: function(id){ return wrapDoc(id ? ref.doc(id) : ref.doc()); },
      onSnapshot: function(cb, err){ return ref.onSnapshot(cb, err); }
    };
  }
  window.makeFirebaseEnv = function(cfg){
    if(!window.firebase) return null;
    var app = firebase.apps && firebase.apps.length ? firebase.app() : firebase.initializeApp(cfg);
    var auth = firebase.auth(), fs = firebase.firestore();
    try{ fs.enablePersistence({ synchronizeTabs:true }).catch(function(){}); }catch(e){}
    var db = {
      doc: function(path){ return wrapDoc(fs.doc(path)); },
      collection: function(path){ return wrapCol(fs.collection(path)); }
    };
    function toUser(u){ return { id:u.uid, name:u.displayName||'', email:u.email||'' }; }
    async function ensureProfile(u){
      try{
        var ref = fs.doc('profiles/'+u.uid), s = await ref.get();
        if(!s.exists){ var d = { name:u.displayName||'', email:u.email||'', createdAt:new Date().toISOString() }; await ref.set(d); return d; }
        return s.data();
      }catch(e){ return null; }
    }
    var pendingName = null;
    return {
      db: db,
      onAuth: function(cb){
        return auth.onAuthStateChanged(async function(u){
          if(!u){ cb(null); return; }
          if(!u.displayName && pendingName){ try{ await u.updateProfile({ displayName:pendingName }); }catch(e){} }
          var prof = await ensureProfile(u);
          var usr = toUser(auth.currentUser||u);
          if(prof && prof.name) usr.name = prof.name;
          cb(usr);
        });
      },
      signIn: function(email, pw){ return auth.signInWithEmailAndPassword(email, pw); },
      signUp: async function(name, email, pw){
        pendingName = name;
        var cred = await auth.createUserWithEmailAndPassword(email, pw);
        try{ await cred.user.updateProfile({ displayName:name }); }catch(e){}
        try{ await fs.doc('profiles/'+cred.user.uid).set({ name:name, email:email, createdAt:new Date().toISOString() }); }catch(e){}
        return cred;
      },
      signOut: function(){ return auth.signOut(); },
      reset: function(email){ return auth.sendPasswordResetEmail(email); },
      role: async function(uid){
        var out = { admin:false, member:false };
        try{ out.admin = (await fs.doc('admins/'+uid).get()).exists; }catch(e){}
        try{ out.member = (await fs.doc('members/'+uid).get()).exists; }catch(e){}
        return out;
      },
      watchRole: function(uid, cb){
        var r = { admin:false, member:false };
        var u1 = fs.doc('admins/'+uid).onSnapshot(function(s){ r.admin = s.exists; cb({ admin:r.admin, member:r.member }); }, function(){});
        var u2 = fs.doc('members/'+uid).onSnapshot(function(s){ r.member = s.exists; cb({ admin:r.admin, member:r.member }); }, function(){});
        return function(){ u1(); u2(); };
      },
      watchPlans: function(admin, uid, cb, err){
        if(admin) return fs.collection('plans').onSnapshot(cb, err);
        var a = [], b = [], got = 0;
        function emit(){
          var m = {}; a.concat(b).forEach(function(d){ m[d.id] = d; });
          cb({ docs:Object.keys(m).map(function(k){ return m[k]; }), metadata:{ fromCache:false } });
        }
        var u1 = fs.collection('plans').where('published','==',true).where('audience','==','all')
          .onSnapshot(function(s){ a = s.docs; got |= 1; emit(); }, err);
        var u2 = fs.collection('plans').where('published','==',true).where('forIds','array-contains',uid)
          .onSnapshot(function(s){ b = s.docs; got |= 2; emit(); }, err);
        return function(){ u1(); u2(); };
      },
      watchLogs: function(admin, uid, cb, err){
        if(admin) return fs.collection('logs').onSnapshot(cb, err);
        return fs.doc('logs/'+uid).onSnapshot(function(s){
          cb({ docs: s.exists ? [{ id:s.id, data:function(){ return s.data(); } }] : [], metadata:{ fromCache:false } });
        }, err);
      },
      dl: {
        save: function(r){
          return new Promise(function(resolve, reject){
            try{
              var type = /\.pdf$/i.test(r.filename) ? 'application/pdf' : /\.ics$/i.test(r.filename) ? 'text/calendar' : /\.json$/i.test(r.filename) ? 'application/json' : 'application/octet-stream';
              var blob = new Blob([r.data], { type:type });
              var mobile = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
              var file = null;
              try{ file = new File([blob], r.filename, { type:type }); }catch(e){}
              if(mobile && file && navigator.canShare && navigator.canShare({ files:[file] })){
                navigator.share({ files:[file], title:r.filename }).then(function(){ resolve({ status:'saved' }); }, function(e){
                  if(e && e.name === 'AbortError'){ resolve({ status:'saved' }); return; }
                  fallback();
                });
                return;
              }
              fallback();
              function fallback(){
                try{
                  var url = URL.createObjectURL(blob), a = document.createElement('a');
                  a.href = url; a.download = r.filename; a.rel = 'noopener';
                  document.body.appendChild(a); a.click();
                  setTimeout(function(){ a.remove(); URL.revokeObjectURL(url); }, 4000);
                  resolve({ status:'saved' });
                }catch(e){ reject(e); }
              }
            }catch(e){ reject(e); }
          });
        }
      }
    };
  };
})();
