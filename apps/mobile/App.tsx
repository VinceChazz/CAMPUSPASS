import React from 'react';
import { SafeAreaView, Text, View } from 'react-native';
export default function App() {
  return <SafeAreaView style={{flex:1,backgroundColor:'#07162b',justifyContent:'center',padding:28}}>
    <View><Text style={{color:'#6f9cff',fontWeight:'700',letterSpacing:3}}>CAMPUSPASS</Text>
      <Text style={{color:'white',fontSize:38,fontWeight:'700',marginTop:18}}>Campus events,{"\n"}made easy.</Text>
      <Text style={{color:'#b3c0d2',fontSize:16,marginTop:12}}>Your mobile ticket wallet is being built in Phase 7.</Text>
    </View>
  </SafeAreaView>;
}
